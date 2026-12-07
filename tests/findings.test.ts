import { describe, expect, it } from "vitest";
import type { Snapshot } from "../lib/archive";
import { headline, realizedForCoin, realizedFunding } from "../lib/findings";
import type { ExchangeRow, PairRow } from "../lib/markets";

describe("realizedFunding", () => {
  const s = [
    { t: "2026-12-05T00:00:00Z", rate: 0.0001 },
    { t: "2026-12-05T08:00:00Z", rate: 0.0002 },
    { t: "2026-12-05T16:00:00Z", rate: -0.0001 },
  ];
  it("accrues the earlier rate over each gap", () => expect(realizedFunding(s, 8, "long", 1000)).toBeCloseTo(0.3));
  it("short is mirrored", () => expect(realizedFunding(s, 8, "short", 1000)).toBeCloseTo(-0.3));
  it("hourly venue accrues 8x per 8h for the same rate", () => expect(realizedFunding(s.slice(0, 2), 1, "long", 1000)).toBeCloseTo(0.8));
  it("missed hours still count elapsed time", () => {
    expect(realizedFunding([{ t: "2026-12-05T00:00:00Z", rate: 0.0001 }, { t: "2026-12-05T03:00:00Z", rate: 0 }], 1, "long", 1000)).toBeCloseTo(0.3);
  });
  it("single point = 0", () => expect(realizedFunding(s.slice(0, 1), 8, "long", 1000)).toBe(0));
});

const ex = (slug: string, taker = 0.05, maker = 0.02): ExchangeRow => ({ id: 1, slug, name: slug.toUpperCase(), maker_fees: maker, taker_fees: taker, oi_usd: 1e9, liquidity_score: 800 });
const pr = (exSlug: string, rate: number | null, oi: number, quote = "USDT"): PairRow => ({ ex: exSlug, ex_id: 1, pair: `SOL/${quote}`, quote, funding_rate: rate, oi_usd: oi, vol_usd: 1e8, exclusions: [], outlier: false, last_updated: null });
const snap = (run: string, pairs: PairRow[]): Snapshot => ({
  run, exchanges: [ex("binance", 0.04), ex("okx"), ex("bybit", 0.055), ex("hyperliquid", 0, 0), ex("websea")], pairs: { SOL: pairs }, coinSlugs: { SOL: "solana" }, coinIds: { SOL: 5426 }, venuePairs: {}, liqCrypto: [], receipts: [],
});

describe("realizedForCoin", () => {
  const snaps = [0, 1, 2, 3].map((h) =>
    snap(`2026-12-05T0${h}:00:00Z`, [
      pr("binance", 0.0001, 5e8),
      pr("okx", -0.0002, 2e8),
      pr("bybit", 0.0008, 1e7), // too thin
      pr("hyperliquid", 0.00005, 3e8), // fee not reported
      pr("websea", -0.01, 9e8), // interval unknown
    ]),
  );
  const r = realizedForCoin(snaps, "SOL", "long");
  it("covers 3 hours", () => expect(r.hours).toBe(3));
  it("keeps only liquid venues with known interval and reported fees", () => expect(r.venues.map((v) => v.slug)).toEqual(["binance", "okx"]));
  it("gap between cheapest and priciest", () => {
    // binance: fees 0.80 + funding 1000*0.0001*3/8 = 0.8375 ; okx: fees 1.00 - 1000*0.0002*3/8 = 0.925
    expect(r.cheapest!.slug).toBe("binance");
    expect(r.priciest!.slug).toBe("okx");
    expect(r.gap).toBeCloseTo(0.0875);
  });
  it("respects similar-liquidity ratio", () => expect(realizedForCoin(snaps, "SOL", "long", { maxOiRatio: 2 }).gap).toBeNull());
  it("headline picks the larger gap side", () => {
    const h = headline(snaps, ["SOL"]);
    expect(h).not.toBeNull();
    expect(h!.gap).toBeGreaterThan(0);
  });
});
