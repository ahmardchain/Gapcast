/**
 * Minimal CoinMarketCap Pro API client.
 *
 * - Key comes from CMC_API_KEY (server/CI only). If unset, no key header is sent, so a
 *   proxy that injects X-CMC_PRO_API_KEY (as in the dev sandbox) still works.
 * - Every call produces a Receipt (endpoint, params, time, status, credits) — never the key.
 * - Retries 429 and 5xx with backoff; never retries 4xx plan/param errors.
 */
export const CMC_BASE = "https://pro-api.coinmarketcap.com";

export type Params = Record<string, string | number | boolean | undefined>;

export interface Receipt {
  endpoint: string;
  params: Record<string, string>;
  url: string;
  requested_at: string;
  http_status: number;
  error_code: number | null;
  error_message: string | null;
  credit_count: number | null;
  elapsed_ms: number;
  attempts: number;
}

export interface CmcResult<T = any> {
  ok: boolean;
  data: T | null;
  body: any;
  receipt: Receipt;
}

export class CmcError extends Error {
  constructor(message: string, public receipt: Receipt) {
    super(message);
  }
}

export type FetchLike = (url: string, init?: { headers?: Record<string, string> }) => Promise<{ status: number; text(): Promise<string> }>;

export interface ClientOptions {
  apiKey?: string;
  fetchImpl?: FetchLike;
  maxAttempts?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
}

export function cleanParams(params: Params): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") out[k] = String(v);
  return out;
}

export function buildUrl(endpoint: string, params: Params = {}): string {
  const qs = new URLSearchParams(cleanParams(params)).toString();
  return `${CMC_BASE}${endpoint}${qs ? `?${qs}` : ""}`;
}

/** curl line to reproduce a call with your own key (key never included). */
export function curlFor(receipt: Pick<Receipt, "url">): string {
  return `curl -s '${receipt.url}' -H 'X-CMC_PRO_API_KEY: $CMC_API_KEY'`;
}

function parseErrorCode(v: unknown): number | null {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function createClient(opts: ClientOptions = {}) {
  const apiKey = opts.apiKey ?? (typeof process !== "undefined" ? process.env.CMC_API_KEY?.trim() : undefined) ?? "";
  const fetchImpl: FetchLike = opts.fetchImpl ?? ((url, init) => fetch(url, init as RequestInit));
  const maxAttempts = opts.maxAttempts ?? 4;
  const sleep = opts.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const now = opts.now ?? (() => new Date());

  async function get<T = any>(endpoint: string, params: Params = {}): Promise<CmcResult<T>> {
    const url = buildUrl(endpoint, params);
    const headers: Record<string, string> = { Accept: "application/json" };
    if (apiKey) headers["X-CMC_PRO_API_KEY"] = apiKey;
    const requested_at = now().toISOString();
    const t0 = Date.now();
    let status = 0;
    let body: any = null;
    let attempts = 0;
    for (;;) {
      attempts++;
      try {
        const res = await fetchImpl(url, { headers });
        status = res.status;
        const raw = await res.text();
        try {
          body = JSON.parse(raw);
        } catch {
          body = { _non_json: raw.slice(0, 500) };
        }
      } catch (e: any) {
        status = 0;
        body = { _fetch_error: String(e?.message ?? e) };
      }
      const retryable = status === 0 || status === 429 || status >= 500;
      if (!retryable || attempts >= maxAttempts) break;
      await sleep(500 * 2 ** (attempts - 1));
    }
    const error_code = parseErrorCode(body?.status?.error_code);
    const receipt: Receipt = {
      endpoint,
      params: cleanParams(params),
      url,
      requested_at,
      http_status: status,
      error_code,
      error_message: body?.status?.error_message || body?._fetch_error || null,
      credit_count: typeof body?.status?.credit_count === "number" ? body.status.credit_count : null,
      elapsed_ms: Date.now() - t0,
      attempts,
    };
    if (apiKey.length >= 16) {
      // belt and braces (real CMC keys are 36-char UUIDs): the key must never appear in anything we keep
      const s = JSON.stringify(receipt);
      if (s.includes(apiKey)) throw new Error("refusing to build a receipt containing the API key");
    }
    const ok = status === 200 && (error_code === null || error_code === 0);
    return { ok, data: ok ? (body?.data ?? null) : null, body, receipt };
  }

  return { get };
}

export type CmcClient = ReturnType<typeof createClient>;
