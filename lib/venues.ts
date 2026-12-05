/**
 * Funding intervals per venue. CMC returns each venue's RAW per-interval funding rate and no
 * interval (validated 2026-12-05: Hyperliquid's CMC rate equals its own hourly rate; OKX's
 * matches its 8h rate). A venue not in this table is shown as "interval unknown" and is not
 * ranked. `checked` says how the interval was confirmed.
 *
 * Caveat: some venues move individual symbols to 4h or 1h funding. We use the venue default
 * for the top coins we archive; per-symbol overrides are listed where we know them.
 */
export interface VenueInterval {
  slug: string; // CMC exchange_slug
  name: string;
  intervalHours: number;
  /** "api": read from the venue's own API; "docs": from the venue's documentation */
  checked: "api" | "docs";
  source: string;
  overrides?: Record<string, number>; // coin symbol -> interval hours
}

export const VENUE_INTERVALS: VenueInterval[] = [
  { slug: "binance", name: "Binance", intervalHours: 8, checked: "docs", source: "https://www.binance.com/en/support/faq/introduction-to-binance-futures-funding-rates-360033525031" },
  { slug: "bybit", name: "Bybit", intervalHours: 8, checked: "docs", source: "https://www.bybit.com/en/help-center/article/Introduction-to-Funding-Rate" },
  { slug: "okx", name: "OKX", intervalHours: 8, checked: "api", source: "https://www.okx.com/api/v5/public/funding-rate?instId=BTC-USDT-SWAP (nextFundingTime - fundingTime = 8h, checked 2026-12-05)" },
  { slug: "hyperliquid", name: "Hyperliquid", intervalHours: 1, checked: "api", source: "https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding (hourly; CMC rate equals Hyperliquid's own hourly rate, checked 2026-12-05)" },
  { slug: "bitget", name: "Bitget", intervalHours: 8, checked: "docs", source: "https://www.bitget.com/support/articles/12560603790233" },
  { slug: "gate", name: "Gate", intervalHours: 8, checked: "docs", source: "https://www.gate.com/help/futures/futures-logic/22162" },
  { slug: "mexc", name: "MEXC", intervalHours: 8, checked: "docs", source: "https://www.mexc.com/support/articles/360044641332" },
  { slug: "bingx", name: "BingX", intervalHours: 8, checked: "docs", source: "https://bingx.com/en/support/articles/360037208733" },
  { slug: "kucoin", name: "KuCoin", intervalHours: 8, checked: "docs", source: "https://www.kucoin.com/support/360053093133" },
  { slug: "htx", name: "HTX", intervalHours: 8, checked: "docs", source: "https://www.htx.com/support/900000089966" },
];

const BY_SLUG = new Map(VENUE_INTERVALS.map((v) => [v.slug, v]));

export function intervalFor(slug: string, coin: string): { hours: number; venue: VenueInterval } | null {
  const v = BY_SLUG.get(slug);
  if (!v) return null;
  return { hours: v.overrides?.[coin.toUpperCase()] ?? v.intervalHours, venue: v };
}

export type FeeStatus = "ok" | "not_reported" | "suspect_fraction" | "missing";

/**
 * CMC reports exchange-wide base fees in PERCENT (0.04 = 0.04%).
 * - 0/0 => "not reported" (e.g. Hyperliquid shows 0/0 but charges a taker fee)
 * - 0 < taker < 0.001 => looks like a fraction, not a percent (e.g. 0.0004): shown, not ranked
 * - negative maker fees are rebates and are kept as reported
 */
export function classifyFee(maker: number | null | undefined, taker: number | null | undefined): FeeStatus {
  if (taker == null || !Number.isFinite(taker)) return "missing";
  if (taker === 0 && (maker == null || maker === 0)) return "not_reported";
  if (taker > 0 && taker < 0.001) return "suspect_fraction";
  if (taker < 0) return "suspect_fraction";
  return "ok";
}
