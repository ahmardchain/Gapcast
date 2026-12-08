/**
 * Raw CMC responses for "View raw JSON".
 *
 * The response used to live only in the per-process memory cache. On Vercel each
 * serverless instance has its own memory, so a link rendered on one instance 404'd
 * on the next. The same memory slot was also overwritten on the next call to that
 * endpoint, so older receipts on /receipts lost their bodies.
 *
 * Each call is now stored by id. On Vercel that store is the regional runtime cache
 * (shared by every instance in the region). Locally and in tests it is an explicit
 * backend, so two stores can share one map the way two instances share the cache.
 * The project runs in iad1; the pages that write and the route that reads are pinned
 * there, because the runtime cache is not shared across regions.
 */
import { gzipSync, gunzipSync } from "node:zlib";
import { getCache, type RuntimeCache } from "@vercel/functions";
import type { Receipt } from "./cmc";

/** Keep in sync with `preferredRegion` on the calculator, /receipts, and /api/raw. */
export const RAW_REGION = "iad1";

const RAW_TTL_SECONDS = 7 * 24 * 60 * 60;
const GZIP_ABOVE = 1_200_000;
const MAX_BYTES = 1_800_000; // runtime cache item limit is 2MB
const LOG_MAX = 200;
const LOG_KEY = "log";

export interface RawCall {
  id: string;
  receipt: Receipt;
  sha256: string;
  cached: boolean;
  cmcTimestamp: string | null;
  curl: string;
}

export interface RawRecord {
  call: RawCall;
  body: unknown;
}

export interface RawBackend {
  get(key: string): Promise<unknown | null>;
  set(key: string, value: unknown): Promise<void>;
}

export interface RawStoreOptions {
  gzipAbove?: number;
  maxBytes?: number;
  logMax?: number;
}

type Packed = { v: 1; record?: RawRecord; gz?: string };

export function isRawId(id: string): boolean {
  return /^[0-9a-f]{10}$/.test(id);
}

export function createMemoryBackend(): RawBackend {
  const map = new Map<string, unknown>();
  return {
    async get(key) {
      return map.has(key) ? map.get(key)! : null;
    },
    async set(key, value) {
      map.set(key, value);
    },
  };
}

function vercelBackend(): RawBackend {
  let cache: RuntimeCache | null = null;
  const client = () => (cache ??= getCache({ namespace: "gapcast" }));
  return {
    async get(key) {
      const v = await client().get(key);
      return v ?? null;
    },
    async set(key, value) {
      await client().set(key, value, { ttl: RAW_TTL_SECONDS, tags: ["gapcast-raw"], name: key });
    },
  };
}

export function packRecord(record: RawRecord, gzipAbove = GZIP_ABOVE): Packed | null {
  let json: string;
  try {
    const s = JSON.stringify(record);
    if (typeof s !== "string") return null;
    json = s;
  } catch {
    return null;
  }
  if (Buffer.byteLength(json) <= gzipAbove) return { v: 1, record };
  return { v: 1, gz: gzipSync(Buffer.from(json)).toString("base64") };
}

function isCall(v: unknown): v is RawCall {
  if (!v || typeof v !== "object") return false;
  const c = v as Partial<RawCall>;
  return typeof c.id === "string" && !!c.receipt && typeof c.receipt.endpoint === "string" && typeof c.sha256 === "string" && typeof c.cached === "boolean";
}

export function unpackRecord(packed: unknown): RawRecord | null {
  if (!packed || typeof packed !== "object") return null;
  const p = packed as Partial<Packed>;
  if (p.v !== 1) return null;
  let record: unknown = p.record;
  if (typeof p.gz === "string") {
    try {
      record = JSON.parse(gunzipSync(Buffer.from(p.gz, "base64")).toString("utf8"));
    } catch {
      return null;
    }
  }
  if (!record || typeof record !== "object" || !("body" in record)) return null;
  const call = (record as { call?: unknown }).call;
  if (!isCall(call)) return null;
  return { call, body: (record as { body: unknown }).body };
}

export function mergeLogs<C extends { id: string }>(newer: C[], older: C[]): C[] {
  const seen = new Set<string>();
  const out: C[] = [];
  for (const c of [...newer, ...older]) {
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    out.push(c);
  }
  return out;
}

function unpackLog(value: unknown): RawCall[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isCall);
}

const rawKey = (id: string) => `raw:${id}`;

export interface RawStore {
  publishCall(call: RawCall, body: unknown): Promise<void>;
  ensureCall(call: RawCall, body: unknown): Promise<void>;
  loadRaw(id: string): Promise<RawRecord | null>;
  loadCalls(): Promise<RawCall[]>;
}

export function createRawStore(backend: RawBackend, options: RawStoreOptions = {}): RawStore {
  const gzipAbove = options.gzipAbove ?? GZIP_ABOVE;
  const maxBytes = options.maxBytes ?? MAX_BYTES;
  const logMax = options.logMax ?? LOG_MAX;
  const localRaw = new Map<string, RawRecord>();
  let localLog: RawCall[] = [];
  let tail = Promise.resolve();
  const enqueue = (fn: () => Promise<void>) => {
    const run = tail.then(fn, fn);
    tail = run.then(
      () => {},
      () => {},
    );
    return run;
  };

  return {
    /** Write the body if this process does not already have it (60s/24h response-cache hits). */
    async ensureCall(call, body) {
      if (localRaw.has(call.id)) return;
      const existing = await backend.get(rawKey(call.id));
      const record = unpackRecord(existing);
      if (record && record.call.id === call.id) {
        localRaw.set(call.id, record);
        return;
      }
      await this.publishCall(call, body);
    },

    async publishCall(call, body) {
      const record = { call, body };
      localRaw.set(call.id, record);
      localLog = mergeLogs([call], localLog).slice(0, logMax);
      const packed = packRecord(record, gzipAbove);
      const size = packed == null ? Number.POSITIVE_INFINITY : Buffer.byteLength(JSON.stringify(packed));
      const writeRaw =
        packed == null || size > maxBytes
          ? Promise.resolve()
          : backend.set(rawKey(call.id), packed).catch((e) => {
              console.error("gapcast: could not store raw response", call.id, e);
            });
      const writeLog = enqueue(async () => {
        try {
          const remote = unpackLog(await backend.get(LOG_KEY));
          localLog = mergeLogs(localLog, remote).slice(0, logMax);
          await backend.set(LOG_KEY, localLog);
        } catch (e) {
          console.error("gapcast: could not store call log", e);
        }
      });
      await Promise.all([writeRaw, writeLog]);
    },

    async loadRaw(id) {
      const local = localRaw.get(id);
      if (local) return local;
      const packed = await backend.get(rawKey(id));
      const record = unpackRecord(packed);
      if (!record || record.call.id !== id) return null;
      localRaw.set(id, record);
      return record;
    },

    async loadCalls() {
      try {
        const remote = unpackLog(await backend.get(LOG_KEY));
        localLog = mergeLogs(localLog, remote).slice(0, logMax);
      } catch (e) {
        console.error("gapcast: could not read call log", e);
      }
      return localLog;
    },
  };
}

const RAW_STORE_VERSION = 2;
const g = globalThis as unknown as { __gapcastRaw?: { version: number; store: RawStore } };

/**
 * One store per process. A module-level variable is not enough: Next bundles the page and
 * the route separately, so each would keep its own Map and /api/raw would 404. globalThis
 * is shared by those bundles. Across Vercel instances the shared part is the runtime cache.
 */
export function getRawStore(): RawStore {
  if (!g.__gapcastRaw || g.__gapcastRaw.version !== RAW_STORE_VERSION) {
    g.__gapcastRaw = { version: RAW_STORE_VERSION, store: createRawStore(process.env.VERCEL === "1" ? vercelBackend() : createMemoryBackend()) };
  }
  return g.__gapcastRaw.store;
}

/** JSON body for GET /api/raw/:id. `null` is the not-found case. */
export function rawJsonResponse(hit: { call: { receipt: Receipt; sha256: string }; body: unknown } | null): Response {
  if (!hit) {
    return Response.json(
      { error: "No raw response is stored for this id. Reload the calculator or receipts page and use the new View raw JSON link." },
      { status: 404, headers: { "cache-control": "no-store" } },
    );
  }
  return new Response(JSON.stringify({ receipt: hit.call.receipt, response_sha256: hit.call.sha256, response: hit.body }, null, 2), {
    status: 200,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
