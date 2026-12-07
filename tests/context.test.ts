import { describe, expect, it } from "vitest";
import { longShare, parseCoinLogo, parseExchangeInfo, parseMarketLiq, parseQuote } from "../lib/context";

// Shapes trimmed from real responses (2026-12-07).
describe("parseExchangeInfo", () => {
  const data = {
    binance: { id: 270, name: "Binance", slug: "binance", logo: "https://s2.coinmarketcap.com/static/img/exchanges/64x64/270.png", urls: { fee: ["https://www.binance.com/en/fee/schedule"] } },
    bybit: { id: 521, name: "Bybit", slug: "bybit", logo: "https://s2.coinmarketcap.com/static/img/exchanges/64x64/521.png", urls: { fee: [] } },
    weird: { id: 1, slug: "weird", urls: { fee: ["javascript:alert(1)", "http://plain.example"] } },
  };
  it("logo and fee page per venue; missing fee page is null", () => {
    const m = parseExchangeInfo(data);
    expect(m.binance).toEqual({ logo: data.binance.logo, feeUrl: "https://www.binance.com/en/fee/schedule" });
    expect(m.bybit.feeUrl).toBeNull();
  });
  it("only https links are kept", () => expect(parseExchangeInfo(data).weird).toEqual({ logo: null, feeUrl: null }));
  it("bad input", () => {
    expect(parseExchangeInfo(null)).toEqual({});
    expect(parseExchangeInfo("x")).toEqual({});
  });
});

describe("parseQuote / parseCoinLogo", () => {
  const quotes = { "5426": { id: 5426, quote: { USD: { price: 60.738, percent_change_24h: 4.44, last_updated: "2026-12-07T02:00:00.000Z" } } } };
  it("USD price and 24h change", () => expect(parseQuote(quotes, 5426)).toEqual({ price: 60.738, change24hPct: 4.44, lastUpdated: "2026-12-07T02:00:00.000Z" }));
  it("array form (symbol queries) and missing id", () => {
    expect(parseQuote({ "5426": [quotes["5426"]] }, 5426)?.price).toBe(60.738);
    expect(parseQuote(quotes, 1)).toBeNull();
    expect(parseQuote({ "1": { quote: { USD: { price: null } } } }, 1)).toBeNull();
  });
  it("logo", () => {
    expect(parseCoinLogo({ "5426": { logo: "https://s2.coinmarketcap.com/static/img/coins/64x64/5426.png" } }, 5426)).toMatch(/5426\.png$/);
    expect(parseCoinLogo({}, 5426)).toBeNull();
  });
});

describe("parseMarketLiq", () => {
  it("market-wide USD liquidations", () => {
    const d = { quotes: [{ symbol: "USD", long_liquidations_1h: 16.6e6, short_liquidations_1h: 3.4e6, long_liquidations_24h: 300e6, short_liquidations_24h: 100e6 }] };
    expect(parseMarketLiq(d)).toEqual({ long1h: 16.6e6, short1h: 3.4e6, long24h: 300e6, short24h: 100e6 });
    expect(longShare(300, 100)).toBe(0.75);
  });
  it("empty or all-zero is null", () => {
    expect(parseMarketLiq({ quotes: [] })).toBeNull();
    expect(parseMarketLiq({ quotes: [{ symbol: "USD" }] })).toBeNull();
    expect(longShare(0, 0)).toBeNull();
  });
});
