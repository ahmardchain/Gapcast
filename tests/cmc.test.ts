import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildUrl, cleanParams, createClient, curlFor, type FetchLike } from "../lib/cmc";

const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8");

function fakeFetch(responses: { status: number; body: string }[] | ((url: string) => { status: number; body: string })) {
  const calls: { url: string; headers?: Record<string, string> }[] = [];
  let i = 0;
  const f: FetchLike = async (url, init) => {
    calls.push({ url, headers: init?.headers });
    const r = typeof responses === "function" ? responses(url) : responses[Math.min(i++, responses.length - 1)];
    return { status: r.status, text: async () => r.body };
  };
  return { f, calls };
}
const KEY = "11111111-2222-3333-4444-555555555555";
const noSleep = async () => {};
const OK = JSON.stringify({ status: { error_code: 0, error_message: null, credit_count: 3 }, data: { x: 1 } });

describe("buildUrl / cleanParams / curlFor", () => {
  it("drops undefined and empty params", () => {
    expect(cleanParams({ a: 1, b: undefined, c: "", d: true })).toEqual({ a: "1", d: "true" });
  });
  it("encodes params", () => {
    expect(buildUrl("/v3/x", { id: "1,2", time_start: "2026-11-01T00:00:00Z" })).toBe(
      "https://pro-api.coinmarketcap.com/v3/x?id=1%2C2&time_start=2026-11-01T00%3A00%3A00Z",
    );
  });
  it("no query string when no params", () => expect(buildUrl("/v1/key/info")).toBe("https://pro-api.coinmarketcap.com/v1/key/info"));
  it("curl line uses an env var, never a key", () => {
    expect(curlFor({ url: "https://pro-api.coinmarketcap.com/v1/key/info" })).toBe(
      "curl -s 'https://pro-api.coinmarketcap.com/v1/key/info' -H 'X-CMC_PRO_API_KEY: $CMC_API_KEY'",
    );
  });
});

describe("createClient.get", () => {
  it("success: data, credits and receipt", async () => {
    const { f, calls } = fakeFetch([{ status: 200, body: OK }]);
    const c = createClient({ apiKey: KEY, fetchImpl: f, sleep: noSleep, now: () => new Date("2026-11-30T10:00:00Z") });
    const r = await c.get("/v1/key/info", { a: 1 });
    expect(r.ok).toBe(true);
    expect(r.data).toEqual({ x: 1 });
    expect(r.receipt).toMatchObject({ endpoint: "/v1/key/info", params: { a: "1" }, http_status: 200, error_code: 0, credit_count: 3, attempts: 1, requested_at: "2026-11-30T10:00:00.000Z" });
    expect(calls[0].headers?.["X-CMC_PRO_API_KEY"]).toBe(KEY);
  });
  it("never puts the key in the receipt or url", async () => {
    const { f } = fakeFetch([{ status: 200, body: OK }]);
    const r = await createClient({ apiKey: KEY, fetchImpl: f, sleep: noSleep }).get("/v1/key/info");
    expect(JSON.stringify(r.receipt)).not.toContain(KEY);
  });
  it("sends no key header when no key is configured (proxy-injected)", async () => {
    const { f, calls } = fakeFetch([{ status: 200, body: OK }]);
    await createClient({ apiKey: "", fetchImpl: f, sleep: noSleep }).get("/v1/key/info");
    expect(calls[0].headers?.["X-CMC_PRO_API_KEY"]).toBeUndefined();
  });
  it("403 / 1006 plan error (real fixture) is not ok and not retried", async () => {
    const { f, calls } = fakeFetch([{ status: 403, body: fixture("plan_error_1006.json") }]);
    const r = await createClient({ apiKey: KEY, fetchImpl: f, sleep: noSleep }).get("/v5/derivatives/liquidations/exchange/list/latest");
    expect(r.ok).toBe(false);
    expect(r.data).toBeNull();
    expect(r.receipt.error_code).toBe(1006);
    expect(r.receipt.error_message).toMatch(/subscription plan/);
    expect(calls).toHaveLength(1);
  });
  it("400 beyond-plan-window error (real fixture) is not retried", async () => {
    const { f, calls } = fakeFetch([{ status: 400, body: fixture("history_window_400.json") }]);
    const r = await createClient({ fetchImpl: f, sleep: noSleep, apiKey: KEY }).get("/v3/cryptocurrency/quotes/historical");
    expect(r.ok).toBe(false);
    expect(r.receipt.error_message).toMatch(/1 months/);
    expect(calls).toHaveLength(1);
  });
  it("string error codes ('0') count as success", async () => {
    const body = JSON.stringify({ status: { error_code: "0", error_message: "", credit_count: 1 }, data: [1] });
    const { f } = fakeFetch([{ status: 200, body }]);
    const r = await createClient({ fetchImpl: f, sleep: noSleep, apiKey: KEY }).get("/v3/cryptocurrency/quotes/latest");
    expect(r.ok).toBe(true);
    expect(r.receipt.error_code).toBe(0);
    expect(r.receipt.error_message).toBeNull();
  });
  it("200 with a non-zero error code is not ok", async () => {
    const body = JSON.stringify({ status: { error_code: 400, error_message: "bad", credit_count: 0 } });
    const { f } = fakeFetch([{ status: 200, body }]);
    expect((await createClient({ fetchImpl: f, sleep: noSleep, apiKey: KEY }).get("/x")).ok).toBe(false);
  });
  it("retries 429 then succeeds", async () => {
    const { f, calls } = fakeFetch([{ status: 429, body: "{}" }, { status: 200, body: OK }]);
    const r = await createClient({ fetchImpl: f, sleep: noSleep, apiKey: KEY }).get("/x");
    expect(r.ok).toBe(true);
    expect(r.receipt.attempts).toBe(2);
    expect(calls).toHaveLength(2);
  });
  it("retries 500 up to maxAttempts then fails", async () => {
    const { f, calls } = fakeFetch([{ status: 500, body: JSON.stringify({ status: { error_code: 500, error_message: "The system is busy" } }) }]);
    const r = await createClient({ fetchImpl: f, sleep: noSleep, maxAttempts: 3, apiKey: KEY }).get("/v1/dex/token/pools");
    expect(r.ok).toBe(false);
    expect(calls).toHaveLength(3);
    expect(r.receipt.attempts).toBe(3);
    expect(r.receipt.error_message).toMatch(/busy/);
  });
  it("network errors are retried and reported", async () => {
    let n = 0;
    const f: FetchLike = async () => {
      n++;
      throw new Error("ECONNRESET");
    };
    const r = await createClient({ fetchImpl: f, sleep: noSleep, maxAttempts: 2, apiKey: KEY }).get("/x");
    expect(n).toBe(2);
    expect(r.receipt.http_status).toBe(0);
    expect(r.receipt.error_message).toBe("ECONNRESET");
  });
  it("non-JSON bodies don't throw", async () => {
    const { f } = fakeFetch([{ status: 502, body: "<html>bad gateway</html>" }]);
    const r = await createClient({ fetchImpl: f, sleep: noSleep, maxAttempts: 1, apiKey: KEY }).get("/x");
    expect(r.ok).toBe(false);
    expect(r.body._non_json).toContain("bad gateway");
  });
  it("backs off exponentially", async () => {
    const waits: number[] = [];
    const { f } = fakeFetch([{ status: 503, body: "{}" }]);
    await createClient({ fetchImpl: f, sleep: async (ms) => void waits.push(ms), maxAttempts: 4, apiKey: KEY }).get("/x");
    expect(waits).toEqual([500, 1000, 2000]);
  });
  it("parses the real derivatives market-pairs fixture", async () => {
    const { f } = fakeFetch([{ status: 200, body: fixture("deriv_pairs_btc.json") }]);
    const r = await createClient({ fetchImpl: f, sleep: noSleep, apiKey: KEY }).get("/v5/cryptocurrency/derivatives/market-pairs/list/latest");
    expect(r.ok).toBe(true);
    expect(r.data.symbol).toBe("BTC");
    expect(r.data.market_pairs[0].exchange_reported_quotes[0]).toHaveProperty("funding_rate");
  });
});
