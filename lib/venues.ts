/**
 * Funding interval for a market. CMC returns each venue's RAW per-interval funding rate
 * (validated 2026-12-05: Hyperliquid's CMC rate equals its own hourly rate; OKX's matches its
 * own rate) but no interval, and the interval varies by contract. We look it up per contract in
 * data/intervals/latest.json (fetched from each venue's API by scripts/fetch-intervals.ts).
 * A market we can't look up is shown as "interval unknown" and is not ranked.
 */
import table from "../data/intervals/latest.json";
import { CONSENSUS_VENUES, INTERVAL_SOURCES, lookupInterval, VENUE_RULES, type IntervalLookup, type IntervalTable } from "./intervals";

export const INTERVALS = table as IntervalTable;

/** Venues we can rank (an interval source exists for them). */
export const RANKABLE_VENUES = [...Object.keys(INTERVAL_SOURCES), ...Object.keys(VENUE_RULES), ...Object.keys(CONSENSUS_VENUES)];

export function intervalFor(slug: string, base: string, quote: string, exchangeSymbol?: string | null): IntervalLookup | null {
  return lookupInterval(INTERVALS, slug, base, quote, exchangeSymbol);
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
