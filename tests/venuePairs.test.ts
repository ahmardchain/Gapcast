import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fetchAllPages, venuePairRowFromCmc } from "../lib/venuePairs";

// Real response: /v5/exchange/derivatives/market-pairs/list/latest?exchange_slug=binance&category=perpetual&limit=20
const probe = JSON.parse(readFileSync(join(__dirname, "..", "data", "probe-derivatives", "06_exchange_deriv_pairs_binance.json"), "utf8"));
const EX = { slug: "binance", id: 270 };

describe("venuePairRowFromCmc", () => {
  it("parses a real Binance perp", () => {
    const r = venuePairRowFromCmc(probe.body.data.market_pairs[0], EX)!;
    expect(r).toMatchObject({ ex: "binance", ex_id: 270, pair: "BTC/USDT", quote: "USDT", base: "BTC", base_xsym: "BTC", base_id: 1 });
    expect(r.funding_rate).toBe(6.436e-5);
    expect(r.oi_usd).toBeGreaterThan(1e9);
    expect(r.index_basis).toBeCloseTo(0.0014907);
    expect(r.last_updated).toBe("2026-12-04T22:51:17.000Z");
  });
  it("parses every pair in the probe", () => {
    const rows = probe.body.data.market_pairs.map((p: any) => venuePairRowFromCmc(p, EX));
    expect(rows.every((r: any) => r && r.base && r.quote)).toBe(true);
  });
  it("keeps the venue's own base symbol (KuCoin XBT)", () => {
    const r = venuePairRowFromCmc({ market_pair_symbol: "XBT/USDT", category: "perpetual", market_pair_base: { symbol: "BTC", exchange_symbol: "XBT", crypto_id: 1 }, market_pair_quote: { symbol: "USDT" }, exchange_reported_quotes: [{ funding_rate: 1e-4 }], quotes: [{ open_interest: 5 }] }, { slug: "kucoin", id: 311 })!;
    expect(r.base).toBe("BTC");
    expect(r.base_xsym).toBe("XBT");
  });
  it("missing or non-numeric funding_rate becomes null, never 0", () => {
    const p = { market_pair_symbol: "ABC/USDT", category: "perpetual", market_pair_base: { symbol: "ABC", crypto_id: 9 }, market_pair_quote: { symbol: "USDT" }, exchange_reported_quotes: [{}], quotes: [{}] };
    expect(venuePairRowFromCmc(p, EX)!.funding_rate).toBeNull();
    expect(venuePairRowFromCmc({ ...p, exchange_reported_quotes: [{ funding_rate: "n/a" }] }, EX)!.funding_rate).toBeNull();
    expect(venuePairRowFromCmc({ ...p, exchange_reported_quotes: undefined }, EX)!.funding_rate).toBeNull();
  });
  it("skips non-perpetuals and rows without a base", () => {
    expect(venuePairRowFromCmc({ category: "futures", market_pair_base: { symbol: "BTC" } }, EX)).toBeNull();
    expect(venuePairRowFromCmc({ category: "perpetual", market_pair_base: {} }, EX)).toBeNull();
    expect(venuePairRowFromCmc(null, EX)).toBeNull();
  });
});

describe("fetchAllPages", () => {
  const pager = (total: number, failAt?: number) => {
    const starts: number[] = [];
    const get = async (start: number, limit: number) => {
      starts.push(start);
      if (failAt != null && start === failAt) return { ok: false, n: 0 };
      return { ok: true, n: Math.max(0, Math.min(limit, total - (start - 1))) };
    };
    return { get, starts };
  };
  it("one short page = done", async () => {
    const { get, starts } = pager(838);
    const r = await fetchAllPages(get, (x) => x.n, 1000);
    expect(starts).toEqual([1]);
    expect(r.complete).toBe(true);
  });
  it("pages until a short page", async () => {
    const { get, starts } = pager(2500);
    const r = await fetchAllPages(get, (x) => x.n, 1000);
    expect(starts).toEqual([1, 1001, 2001]);
    expect(r.pages.map((p) => p.n)).toEqual([1000, 1000, 500]);
    expect(r.complete).toBe(true);
  });
  it("exact multiple: fetches one empty page to confirm the end", async () => {
    const { get, starts } = pager(2000);
    await fetchAllPages(get, (x) => x.n, 1000);
    expect(starts).toEqual([1, 1001, 2001]);
  });
  it("a failed page stops and is reported incomplete", async () => {
    const { get } = pager(5000, 1001);
    const r = await fetchAllPages(get, (x) => x.n, 1000);
    expect(r.pages).toHaveLength(2);
    expect(r.complete).toBe(false);
  });
  it("maxPages caps runaway paging", async () => {
    const { get, starts } = pager(1e9);
    const r = await fetchAllPages(get, (x) => x.n, 1000, 3);
    expect(starts).toHaveLength(3);
    expect(r.complete).toBe(false);
  });
});
