import { describe, expect, it } from "vitest";
import type { RawBackend, RawCall } from "../lib/rawStore";
import { createMemoryBackend, createRawStore, getRawStore, isRawId, mergeLogs, rawJsonResponse, unpackRecord } from "../lib/rawStore";

function call(id: string, endpoint = "/v1/key/info"): RawCall {
  return {
    id,
    receipt: {
      endpoint,
      params: { id: "5426" },
      url: `https://pro-api.coinmarketcap.com${endpoint}`,
      requested_at: "2026-12-08T02:54:38.000Z",
      http_status: 200,
      error_code: 0,
      error_message: null,
      credit_count: 1,
      elapsed_ms: 42,
      attempts: 1,
    },
    sha256: `hash-${id}`,
    cached: false,
    cmcTimestamp: "2026-12-08T02:54:38.000Z",
    curl: "curl -s 'https://pro-api.coinmarketcap.com/v1/key/info' -H 'X-CMC_PRO_API_KEY: $CMC_API_KEY'",
  };
}

const id = (n: number) => n.toString(16).padStart(10, "0");

/** Same lossy round-trip the runtime cache does: JSON.stringify then JSON.parse. */
function jsonBackend(): RawBackend {
  const map = new Map<string, unknown>();
  return {
    async get(key) {
      return map.has(key) ? map.get(key)! : null;
    },
    async set(key, value) {
      map.set(key, JSON.parse(JSON.stringify(value)));
    },
  };
}

/** A second store on the same backend is another serverless instance. */
function twoInstances(backend: RawBackend = jsonBackend(), opts?: Parameters<typeof createRawStore>[1]) {
  return { a: createRawStore(backend, opts), b: createRawStore(backend, opts), backend };
}

describe("raw response store", () => {
  it("serves a body stored on another instance", async () => {
    const { a, b } = twoInstances();
    const c = call("0584443b24");
    const body = { status: { error_code: 0, credit_count: 1 }, data: { symbol: "SOL" } };
    await a.publishCall(c, body);
    expect(await b.loadRaw(c.id)).toEqual({ call: c, body });
  });

  it("keeps an older response after the same endpoint is fetched again", async () => {
    const { a, b } = twoInstances();
    const first = call("aaaaaaaaaa", "/v2/cryptocurrency/quotes/latest");
    const second = call("bbbbbbbbbb", "/v2/cryptocurrency/quotes/latest");
    await a.publishCall(first, { n: 1 });
    await a.publishCall(second, { n: 2 });
    expect((await b.loadRaw(first.id))?.body).toEqual({ n: 1 });
    expect((await b.loadRaw(second.id))?.body).toEqual({ n: 2 });
    expect((await b.loadCalls()).map((c) => c.id)).toEqual([second.id, first.id]);
  });

  it("merges call logs from two instances and caps the list without dropping stored bodies", async () => {
    const { a, b } = twoInstances();
    await a.publishCall(call(id(1)), { n: 1 });
    await b.publishCall(call(id(2)), { n: 2 });
    expect((await a.loadCalls()).map((c) => c.id).sort()).toEqual([id(1), id(2)]);

    const { a: writer, b: reader } = twoInstances(jsonBackend(), { logMax: 3 });
    for (let n = 0; n < 5; n++) await writer.publishCall(call(id(n)), { n });
    const ids = (await reader.loadCalls()).map((c) => c.id);
    expect(ids).toEqual([id(4), id(3), id(2)]);
    expect((await reader.loadRaw(id(0)))?.body).toEqual({ n: 0 });
  });

  it("keeps every call when several are published at once", async () => {
    const { a, b } = twoInstances();
    const calls = [call(id(1)), call(id(2)), call(id(3))];
    await Promise.all(calls.map((c, n) => a.publishCall(c, { n })));
    expect((await b.loadCalls()).map((c) => c.id).sort()).toEqual(calls.map((c) => c.id).sort());
    for (const [n, c] of calls.entries()) expect((await b.loadRaw(c.id))?.body).toEqual({ n });
  });

  it("round-trips a body too big to store as plain JSON", async () => {
    const seen: { key: string; value: unknown }[] = [];
    const inner = jsonBackend();
    const backend: RawBackend = {
      async get(key) {
        return inner.get(key);
      },
      async set(key, value) {
        seen.push({ key, value });
        await inner.set(key, value);
      },
    };
    const { a, b } = twoInstances(backend, { gzipAbove: 80 });
    const c = call(id(9));
    const body = { blob: "x".repeat(400) };
    await a.publishCall(c, body);
    const raw = seen.find((s) => s.key === `raw:${c.id}`);
    expect(raw?.value).toMatchObject({ v: 1, gz: expect.any(String) });
    expect((await b.loadRaw(c.id))?.body).toEqual(body);
  });

  it("does not send a payload over the cache limit, and still serves it from the instance that fetched it", async () => {
    const seen: string[] = [];
    const backend: RawBackend = {
      async get() {
        return null;
      },
      async set(key) {
        seen.push(key);
      },
    };
    const { a, b } = twoInstances(backend, { maxBytes: 40, gzipAbove: 1_000_000 });
    const c = call(id(4));
    await a.publishCall(c, { blob: "y".repeat(200) });
    expect(seen.some((k) => k.startsWith("raw:"))).toBe(false);
    expect((await a.loadRaw(c.id))?.body).toEqual({ blob: "y".repeat(200) });
    expect(await b.loadRaw(c.id)).toBeNull();
  });

  it("ignores a corrupt cache entry", async () => {
    const backend = createMemoryBackend();
    await backend.set("raw:0123456789", { v: 1, record: { call: { id: "0123456789" } } });
    await backend.set("log", [{ nope: true }, call(id(3))]);
    const store = createRawStore(backend);
    expect(await store.loadRaw("0123456789")).toBeNull();
    expect(unpackRecord({ v: 1, gz: "!!!" })).toBeNull();
    expect((await store.loadCalls()).map((c) => c.id)).toEqual([id(3)]);
  });

  it("rejects ids that are not a receipt id", () => {
    expect(isRawId("0584443b24")).toBe(true);
    expect(isRawId("0584443b2")).toBe(false);
    expect(isRawId("0584443b2g")).toBe(false);
    expect(isRawId("../secret")).toBe(false);
  });
});

describe("GET /api/raw response", () => {
  it("returns the receipt, the hash and the exact body", async () => {
    const c = call("0584443b24");
    const body = { data: { market_pairs: [{ market_pair_symbol: "SOL/USDT" }] } };
    const res = rawJsonResponse({ call: c, body });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(res.headers.get("cache-control")).toBe("no-store");
    const json = await res.json();
    expect(json).toEqual({ receipt: c.receipt, response_sha256: c.sha256, response: body });
    expect(JSON.stringify(json.response)).toBe(JSON.stringify(body));
  });

  it("404s when nothing is stored for the id, without blaming one server's memory", async () => {
    const res = rawJsonResponse(null);
    expect(res.status).toBe(404);
    const json = await res.json();
    expect(json.error).toMatch(/No raw response is stored/);
    expect(json.error).not.toMatch(/this server's cache/);
  });
});

describe("process store", () => {
  it("is one store for every caller in the process", async () => {
    delete (globalThis as { __gapcastRaw?: unknown }).__gapcastRaw;
    const first = getRawStore();
    const c = call("abcdef0123");
    await first.publishCall(c, { shared: true });
    expect(getRawStore()).toBe(first);
    expect((await getRawStore().loadRaw(c.id))?.body).toEqual({ shared: true });
  });

  it("ensureCall fills a backend that does not have the id yet, and does not duplicate the log", async () => {
    const { a, b } = twoInstances();
    const c = call(id(8));
    await a.ensureCall(c, { n: 1 });
    await a.ensureCall(c, { n: 1 });
    expect((await b.loadRaw(c.id))?.body).toEqual({ n: 1 });
    expect(await b.loadCalls()).toHaveLength(1);
  });
});

describe("mergeLogs", () => {
  it("puts the newer call first and drops duplicates", () => {
    expect(mergeLogs([call("bbbbbbbbbb")], [call("aaaaaaaaaa"), call("bbbbbbbbbb")]).map((c) => c.id)).toEqual(["bbbbbbbbbb", "aaaaaaaaaa"]);
  });
});
