import { describe, expect, it } from "vitest";
import { baseCandidates, intervalMix, lookupInterval, parseVenueIntervals, type IntervalTable } from "../lib/intervals";
import { costVenue, type VenueMarket } from "../lib/cost";
import { INTERVALS, intervalFor } from "../lib/venues";

// Shapes trimmed from real responses fetched 2026-12-07.
describe("parseVenueIntervals", () => {
  it("okx: fundingTime - prevFundingTime, swaps only", () => {
    const body = { data: [
      { instId: "BTC-USDT-SWAP", fundingTime: "1796630400000", prevFundingTime: "1796601600000" },
      { instId: "CHIP-USDT-SWAP", fundingTime: "1796616000000", prevFundingTime: "1796601600000" },
      { instId: "ETH-USD-SWAP", fundingTime: "1796630400000", nextFundingTime: "1796659200000" },
      { instId: "BTC-USDT-251226", fundingTime: "1", prevFundingTime: "0" },
    ] };
    expect(parseVenueIntervals("okx", body)).toEqual({ "BTC/USDT": 8, "CHIP/USDT": 4, "ETH/USD": 8 });
  });
  it("gate: funding_interval in seconds", () => {
    expect(parseVenueIntervals("gate", [{ name: "BTC_USDT", funding_interval: 28800 }, { name: "0G_USDT", funding_interval: 14400 }])).toEqual({ "BTC/USDT": 8, "0G/USDT": 4 });
  });
  it("mexc: collectCycle in hours", () => {
    expect(parseVenueIntervals("mexc", { data: [{ symbol: "BTC_USDT", collectCycle: 8 }, { symbol: "XAU_USDT", collectCycle: 4 }] })).toEqual({ "BTC/USDT": 8, "XAU/USDT": 4 });
  });
  it("kucoin: granularity in ms, perpetuals only, XBT kept as the venue's symbol", () => {
    const body = { data: [
      { type: "FFWCSX", baseCurrency: "XBT", quoteCurrency: "USDT", fundingRateGranularity: 28800000 },
      { type: "FFWCSX", baseCurrency: "WIF", quoteCurrency: "USDT", currentFundingRateGranularity: 14400000, fundingRateGranularity: 28800000 },
      { type: "FFICSX", baseCurrency: "XBT", quoteCurrency: "USD", fundingRateGranularity: null },
    ] };
    expect(parseVenueIntervals("kucoin", body)).toEqual({ "XBT/USDT": 8, "WIF/USDT": 4 });
  });
  it("bitget: string hours, USDT suffix", () => {
    expect(parseVenueIntervals("bitget", { data: [{ symbol: "BTCUSDT", fundingRateInterval: "8" }, { symbol: "ENAUSDT", fundingRateInterval: "4" }] })).toEqual({ "BTC/USDT": 8, "ENA/USDT": 4 });
  });
  it("bingx: fundingIntervalHours", () => {
    expect(parseVenueIntervals("bingx", { data: [{ symbol: "BTC-USDT", fundingIntervalHours: 8 }, { symbol: "PEPE-USDT", fundingIntervalHours: 1 }] })).toEqual({ "BTC/USDT": 8, "PEPE/USDT": 1 });
  });
  it("htx: settlement_period, swaps only", () => {
    expect(parseVenueIntervals("htx", { data: [{ contract_code: "BTC-USDT", settlement_period: "8", business_type: "swap" }, { contract_code: "BTC-USDT-251226", settlement_period: "8", business_type: "futures" }] })).toEqual({ "BTC/USDT": 8 });
  });
  it("bad or empty bodies give an empty map, not a throw", () => {
    expect(parseVenueIntervals("gate", { message: "error" })).toEqual({});
    expect(parseVenueIntervals("okx", null)).toEqual({});
    expect(parseVenueIntervals("mexc", { data: [{ symbol: "X_USDT", collectCycle: 0 }] })).toEqual({});
    expect(parseVenueIntervals("unknown-venue", { data: [] })).toEqual({});
  });
});

describe("baseCandidates", () => {
  it("venue symbol first, then CMC symbol, then without 1000x prefix", () => expect(baseCandidates("PEPE", "1000PEPE")).toEqual(["1000PEPE", "PEPE"]));
  it("bitcoin aliases", () => expect(baseCandidates("BTC")).toEqual(["BTC", "XBT"]));
});

const T: IntervalTable = {
  generated_at: "2026-12-07T00:00:00Z",
  venues: {
    gate: { source: "gate-url", fetched_at: "t", ok: true, hours: { "BTC/USDT": 8, "WIF/USDT": 4, "1000PEPE/USDT": 8 } },
    mexc: { source: "mexc-url", fetched_at: "t", ok: true, hours: { "BTC/USDT": 8, "WIF/USDT": 4 } },
    kucoin: { source: "kucoin-url", fetched_at: "t", ok: true, hours: { "XBT/USDT": 8, "ENA/USDT": 8 } },
    okx: { source: "okx-url", fetched_at: "t", ok: false, error: "HTTP 500", hours: { "ENA/USDT": 4 } },
  },
};

describe("lookupInterval", () => {
  it("per-contract interval from the venue's API", () => {
    expect(lookupInterval(T, "gate", "WIF", "USDT")).toMatchObject({ hours: 4, basis: "venue_api" });
    expect(lookupInterval(T, "gate", "BTC", "USDT")?.hours).toBe(8);
  });
  it("matches the venue's own symbol (XBT, 1000PEPE)", () => {
    expect(lookupInterval(T, "kucoin", "BTC", "USDT", "XBT")?.hours).toBe(8);
    expect(lookupInterval(T, "kucoin", "BTC", "USDT")?.hours).toBe(8);
    expect(lookupInterval(T, "gate", "PEPE", "USDT", "1000PEPE")?.hours).toBe(8);
  });
  it("contract missing from a venue's list -> null (not guessed)", () => {
    expect(lookupInterval(T, "gate", "ENA", "USDT")).toBeNull();
    expect(lookupInterval(T, "gate", "BTC", "USDC")).toBeNull();
  });
  it("venue rule: Hyperliquid is always hourly", () => expect(lookupInterval(T, "hyperliquid", "ANYTHING", "USDC")).toMatchObject({ hours: 1, basis: "venue_rule" }));
  it("blocked venues: 8h only when every checkable venue agrees", () => {
    expect(lookupInterval(T, "binance", "BTC", "USDT")).toMatchObject({ hours: 8, basis: "consensus" });
    expect(lookupInterval(T, "binance", "WIF", "USDT")).toBeNull(); // 4h elsewhere
    expect(lookupInterval(T, "bybit", "ENA", "USDT")).toBeNull(); // only one healthy venue lists it (okx failed)
  });
  it("unknown venue -> null", () => expect(lookupInterval(T, "websea", "BTC", "USDT")).toBeNull());
  it("intervalMix counts contracts per interval", () => expect(intervalMix(T).gate).toEqual({ "8h": 2, "4h": 1 }));
});

describe("committed table (data/intervals/latest.json)", () => {
  it("covers every venue we fetch, each with contracts", () => {
    for (const slug of ["okx", "gate", "mexc", "kucoin", "bitget", "bingx", "htx"]) expect(Object.keys(INTERVALS.venues[slug]?.hours ?? {}).length).toBeGreaterThan(100);
  });
  it("BTC is 8h on Gate and Bitget", () => {
    expect(intervalFor("gate", "BTC", "USDT")?.hours).toBe(8);
    expect(intervalFor("bitget", "BTC", "USDT")?.hours).toBe(8);
  });
});

describe("cost engine uses the contract's own interval", () => {
  const m = (slug: string): VenueMarket => ({
    exchangeSlug: slug, exchangeName: slug, pair: "WIF/USDT", quote: "USDT", fundingRate: 0.0001, oiUsd: 5e7, volUsd: 1e8,
    lastUpdated: "2026-12-07T00:00:00Z", makerPct: 0.02, takerPct: 0.05, liquidityScore: null, excludedByCmc: [], outlier: false, base: "WIF",
  });
  const of = (slug: string, base: string, quote: string, x?: string | null) => lookupInterval(T, slug, base, quote, x);
  it("a 4h contract pays twice as often as an 8h one", () => {
    const c = costVenue(m("gate"), "WIF", { side: "long", sizeUsd: 1000, holdHours: 24 }, new Date("2026-12-07T00:30:00Z"), 60, of);
    expect(c.intervalHours).toBe(4);
    expect(c.funding).toBeCloseTo(0.6); // 6 payments x $0.10
  });
  it("blocked venue without consensus is not ranked", () => {
    const c = costVenue(m("binance"), "WIF", { side: "long", sizeUsd: 1000, holdHours: 24 }, new Date("2026-12-07T00:30:00Z"), 60, of);
    expect(c.exclusions).toContain("interval_unknown");
    expect(c.funding).toBeNull();
  });
});
