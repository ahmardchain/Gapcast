import { describe, expect, it } from "vitest";
import { annualisedPct, buildBill, costVenue, crowdedSide, feeCost, fundingCost, onePerExchange, type VenueMarket } from "../lib/cost";
import type { IntervalOf } from "../lib/cost";
import { classifyFee } from "../lib/venues";

// Deterministic intervals for the engine tests (the real table is tested in intervals.test.ts).
const IV: IntervalOf = (slug) =>
  ({ hyperliquid: 1, binance: 8, bybit: 8, okx: 8, bitget: 8, gate: 8, mexc: 8, kucoin: 8, bingx: 8, htx: 8 } as Record<string, number>)[slug]
    ? { hours: ({ hyperliquid: 1 } as Record<string, number>)[slug] ?? 8, basis: "venue_api", source: "test" }
    : null;

const NOW = new Date("2026-12-05T03:00:00Z");
const mk = (o: Partial<VenueMarket>): VenueMarket => ({
  exchangeSlug: "binance", exchangeName: "Binance", pair: "SOL/USDT", quote: "USDT", fundingRate: 0.0001, oiUsd: 5e8, volUsd: 1e9,
  lastUpdated: "2026-12-05T02:59:00Z", makerPct: 0.02, takerPct: 0.04, liquidityScore: 900, excludedByCmc: [], outlier: false, ...o,
});

describe("feeCost", () => {
  it("charges taker on open and close", () => expect(feeCost(1000, 0.04)).toBeCloseTo(0.8));
  it("zero fee", () => expect(feeCost(1000, 0)).toBe(0));
  it("scales with size", () => expect(feeCost(10_000, 0.055)).toBeCloseTo(11));
});

describe("fundingCost", () => {
  it("long pays positive funding: $1,000, 0.01%/8h, 7 days = 21 payments = $2.10", () => {
    expect(fundingCost("long", 1000, 0.0001, 8, 168)).toBeCloseTo(2.1);
  });
  it("short receives positive funding", () => expect(fundingCost("short", 1000, 0.0001, 8, 168)).toBeCloseTo(-2.1));
  it("negative funding: long gets paid", () => expect(fundingCost("long", 1000, -0.0002, 8, 24)).toBeCloseTo(-0.6));
  it("negative funding: short pays", () => expect(fundingCost("short", 1000, -0.0002, 8, 24)).toBeCloseTo(0.6));
  it("hourly venue: 0.00125%/h for 24h = 24 payments", () => expect(fundingCost("long", 1000, 0.0000125, 1, 24)).toBeCloseTo(0.3));
  it("same daily cost on 1h vs 8h venues when rates are equivalent", () => {
    expect(fundingCost("long", 1000, 0.0000125, 1, 72)).toBeCloseTo(fundingCost("long", 1000, 0.0001, 8, 72));
  });
  it("partial intervals count as expected fraction", () => expect(fundingCost("long", 1000, 0.0001, 8, 4)).toBeCloseTo(0.05));
  it("zero hold = zero funding", () => expect(fundingCost("long", 1000, 0.001, 8, 0)).toBe(0));
  it("rejects bad interval / negative hold", () => {
    expect(() => fundingCost("long", 1000, 0.0001, 0, 8)).toThrow();
    expect(() => fundingCost("long", 1000, 0.0001, 8, -1)).toThrow();
  });
});

describe("annualisedPct", () => {
  it("0.01%/8h ≈ 10.95%/yr", () => expect(annualisedPct(0.0001, 8)).toBeCloseTo(10.95));
  it("0.00125%/h ≈ 10.95%/yr", () => expect(annualisedPct(0.0000125, 1)).toBeCloseTo(10.95));
});

describe("classifyFee", () => {
  it.each([
    [0.02, 0.04, "ok"],
    [-0.025, 0.075, "ok"],
    [0, 0.01, "ok"],
    [0, 0, "not_reported"],
    [null, 0, "not_reported"],
    [0.0004, 0.0004, "suspect_fraction"],
    [0.02, -0.01, "suspect_fraction"],
    [0.02, null, "missing"],
    [0.02, NaN, "missing"],
  ])("maker %s taker %s -> %s", (m, t, s) => expect(classifyFee(m as any, t as any)).toBe(s));
});

describe("costVenue", () => {
  const pos = { side: "long" as const, sizeUsd: 1000, holdHours: 168 };
  it("full cost", () => {
    const c = costVenue(mk({}), "SOL", pos, NOW, 60, IV);
    expect(c.fees).toBeCloseTo(0.8);
    expect(c.funding).toBeCloseTo(2.1);
    expect(c.total).toBeCloseTo(2.9);
    expect(c.exclusions).toEqual([]);
    expect(c.ageMinutes).toBeCloseTo(1);
  });
  it("unknown interval: shown, not ranked, no total", () => {
    const c = costVenue(mk({ exchangeSlug: "websea" }), "SOL", pos, NOW, 60, IV);
    expect(c.exclusions).toContain("interval_unknown");
    expect(c.total).toBeNull();
    expect(c.fees).toBeCloseTo(0.8);
  });
  it("0/0 fees = not reported, not free", () => {
    const c = costVenue(mk({ exchangeSlug: "hyperliquid", makerPct: 0, takerPct: 0 }), "SOL", pos, NOW, 60, IV);
    expect(c.exclusions).toEqual(["fee_not_reported"]);
    expect(c.fees).toBeNull();
    expect(c.funding).not.toBeNull();
  });
  it("taker override makes a fee-less venue rankable", () => {
    const c = costVenue(mk({ exchangeSlug: "hyperliquid", makerPct: 0, takerPct: 0 }), "SOL", { ...pos, takerPctOverride: 0.045 }, NOW, 60, IV);
    expect(c.exclusions).toEqual([]);
    expect(c.fees).toBeCloseTo(0.9);
  });
  it("taker override applies to every venue", () => expect(costVenue(mk({}), "SOL", { ...pos, takerPctOverride: 0.02 }, NOW, 60, IV).fees).toBeCloseTo(0.4));
  it("suspected fraction fee is not ranked", () => expect(costVenue(mk({ makerPct: 0.0004, takerPct: 0.0004 }), "SOL", pos, NOW, 60, IV).exclusions).toContain("fee_suspect"));
  it("missing funding rate", () => expect(costVenue(mk({ fundingRate: null }), "SOL", pos, NOW, 60, IV).exclusions).toContain("no_funding_rate"));
  it("stale data", () => expect(costVenue(mk({ lastUpdated: "2026-12-05T01:00:00Z" }), "SOL", pos, NOW, 60, IV).exclusions).toContain("stale"));
  it("CMC outlier", () => expect(costVenue(mk({ outlier: true }), "SOL", pos, NOW, 60, IV).exclusions).toContain("cmc_outlier"));
  it("no open interest", () => expect(costVenue(mk({ oiUsd: 0 }), "SOL", pos, NOW, 60, IV).exclusions).toContain("no_open_interest"));
});

describe("buildBill", () => {
  const pos = { side: "long" as const, sizeUsd: 1000, holdHours: 168 };
  const markets = [
    mk({ exchangeSlug: "binance", fundingRate: 0.0001, oiUsd: 5e9 }),
    mk({ exchangeSlug: "okx", exchangeName: "OKX", fundingRate: 0.0003, oiUsd: 2e9, takerPct: 0.05 }),
    mk({ exchangeSlug: "bybit", exchangeName: "Bybit", fundingRate: -0.0001, oiUsd: 1e9, takerPct: 0.055 }),
    mk({ exchangeSlug: "mexc", exchangeName: "MEXC", fundingRate: -0.002, oiUsd: 500_000 }), // too thin
    mk({ exchangeSlug: "websea", exchangeName: "Websea", fundingRate: -0.003, oiUsd: 9e9 }), // interval unknown
  ];
  const bill = buildBill(markets, "SOL", pos, { now: NOW, intervalOf: IV });
  it("ranks cheapest first among liquid, complete venues", () => {
    expect(bill.ranked.map((c) => c.market.exchangeSlug)).toEqual(["bybit", "binance", "okx"]);
  });
  it("cheapest can be negative (you get paid)", () => expect(bill.cheapest!.total!).toBeLessThan(0));
  it("spread is priciest - cheapest", () => expect(bill.spread).toBeCloseTo(bill.priciest!.total! - bill.cheapest!.total!));
  it("thin venues are listed separately, never the cheapest", () => {
    expect(bill.thin.map((c) => c.market.exchangeSlug)).toEqual(["mexc"]);
  });
  it("venues with missing data are unranked with reasons", () => {
    expect(bill.unranked.map((c) => [c.market.exchangeSlug, c.exclusions])).toEqual([["websea", ["interval_unknown"]]]);
  });
  it("maxRanked keeps the top N by open interest", () => {
    const b = buildBill(markets, "SOL", pos, { now: NOW, maxRanked: 2, intervalOf: IV });
    expect(b.ranked.map((c) => c.market.exchangeSlug).sort()).toEqual(["binance", "okx"]);
    expect(b.thin.map((c) => c.market.exchangeSlug)).toContain("bybit");
  });
  it("short reverses the order", () => {
    const b = buildBill(markets, "SOL", { ...pos, side: "short" }, { now: NOW, intervalOf: IV });
    expect(b.ranked[0].market.exchangeSlug).toBe("okx");
  });
  it("empty input", () => {
    const b = buildBill([], "SOL", pos, { now: NOW, intervalOf: IV });
    expect(b).toMatchObject({ ranked: [], cheapest: null, spread: null });
  });
});

describe("onePerExchange", () => {
  it("prefers USDT, then highest OI", () => {
    const out = onePerExchange([
      mk({ quote: "USDC", pair: "SOL/USDC", oiUsd: 9e9 }),
      mk({ quote: "USDT", pair: "SOL/USDT", oiUsd: 1e8 }),
      mk({ quote: "USDT", pair: "1000SOL/USDT", oiUsd: 2e8 }),
      mk({ exchangeSlug: "hyperliquid", quote: "USDC", pair: "SOL/USDC" }),
    ]);
    expect(out.map((m) => `${m.exchangeSlug}:${m.pair}`).sort()).toEqual(["binance:1000SOL/USDT", "hyperliquid:SOL/USDC"]);
  });
});

describe("crowdedSide", () => {
  it("longs wiped out", () => {
    const c = crowdedSide({ long: 910, short: 90 }, "1h", "BTC");
    expect(c.side).toBe("long");
    expect(c.sentence).toMatch(/91% of the \$1,000 in BTC liquidations/);
  });
  it("shorts squeezed", () => expect(crowdedSide({ long: 2e6, short: 8e6 }, "24h", "SOL").sentence).toMatch(/Shorts are getting squeezed: 80% of the \$10.0M/));
  it("balanced", () => expect(crowdedSide({ long: 55, short: 45 }, "4h", "ETH").side).toBeNull());
  it("none", () => expect(crowdedSide({ long: 0, short: 0 }, "1h", "ETH").sentence).toMatch(/No ETH liquidations/));
});
