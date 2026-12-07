/**
 * What a perp position costs to hold, per venue. Pure functions.
 *
 *   fees    = size × taker% × 2                          (open + close, taker both ways)
 *   funding = size × rate × (holdHours / intervalHours)  (long pays when rate > 0;
 *             short pays when rate < 0; negative cost = you get paid)
 *   total   = fees + funding
 *
 * Funding assumes the current rate holds for the whole hold time and that the position
 * notional stays at `size` (no price change). The number of payments is the expected value
 * holdHours / interval; actual payment count depends on when you open relative to the
 * funding timestamps.
 */
import type { IntervalLookup } from "./intervals";
import { classifyFee, intervalFor, type FeeStatus } from "./venues";

/** Interval resolver: (venue slug, base, quote, venue's own base symbol) -> interval or null. */
export type IntervalOf = (slug: string, base: string, quote: string, exchangeSymbol?: string | null) => IntervalLookup | null;

export type Side = "long" | "short";

export interface PositionInput {
  side: Side;
  sizeUsd: number;
  holdHours: number;
  /** optional override of the taker fee, in percent (0.04 = 0.04%) for every venue */
  takerPctOverride?: number | null;
}

export function feeCost(sizeUsd: number, takerPct: number): number {
  return sizeUsd * (takerPct / 100) * 2;
}

export function fundingCost(side: Side, sizeUsd: number, ratePerInterval: number, intervalHours: number, holdHours: number): number {
  if (!(intervalHours > 0)) throw new Error("intervalHours must be > 0");
  if (holdHours < 0) throw new Error("holdHours must be >= 0");
  const payments = holdHours / intervalHours;
  const longPays = sizeUsd * ratePerInterval * payments;
  return side === "long" ? longPays : -longPays;
}

/** Funding rate annualised as a % (for display), given its interval. */
export function annualisedPct(ratePerInterval: number, intervalHours: number): number {
  return ratePerInterval * (8760 / intervalHours) * 100;
}

/** One venue's market for a coin, as extracted from CMC. */
export interface VenueMarket {
  exchangeSlug: string;
  exchangeName: string;
  pair: string;
  quote: string;
  fundingRate: number | null;
  oiUsd: number | null;
  volUsd: number | null;
  lastUpdated: string | null;
  makerPct: number | null;
  takerPct: number | null;
  liquidityScore: number | null;
  excludedByCmc: string[];
  outlier: boolean;
  /** CMC base symbol (e.g. BTC); falls back to the coin being priced */
  base?: string;
  /** the venue's own base symbol from CMC (e.g. XBT on KuCoin, 1000PEPE) */
  baseExchangeSymbol?: string | null;
}

export type Exclusion =
  | "no_funding_rate"
  | "interval_unknown"
  | "fee_not_reported"
  | "fee_suspect"
  | "fee_missing"
  | "cmc_outlier"
  | "no_open_interest"
  | "stale";

export interface VenueCost {
  market: VenueMarket;
  intervalHours: number | null;
  intervalSource: string | null;
  intervalBasis: "venue_api" | "venue_rule" | "consensus" | null;
  feeStatus: FeeStatus;
  takerUsed: number | null;
  fees: number | null;
  funding: number | null;
  total: number | null;
  annualisedFundingPct: number | null;
  ageMinutes: number | null;
  /** why it can't be ranked (empty = rankable) */
  exclusions: Exclusion[];
}

export interface RankOptions {
  now?: Date;
  /** venues ranked = top N by open interest among rankable markets */
  maxRanked?: number;
  /** data older than this is "stale" and not ranked */
  staleMinutes?: number;
  /** minimum open interest (USD) to be ranked at all */
  minOiUsd?: number;
  /** defaults to the committed per-contract table (data/intervals/latest.json) */
  intervalOf?: IntervalOf;
}

export interface Bill {
  ranked: VenueCost[]; // cheapest first
  thin: VenueCost[]; // complete data but outside the liquid set
  unranked: VenueCost[]; // missing something; each has exclusions
  cheapest: VenueCost | null;
  priciest: VenueCost | null;
  /** priciest.total - cheapest.total */
  spread: number | null;
}

export function costVenue(m: VenueMarket, coin: string, pos: PositionInput, now: Date, staleMinutes: number, intervalOf: IntervalOf = intervalFor): VenueCost {
  const exclusions: Exclusion[] = [];
  const iv = intervalOf(m.exchangeSlug, m.base ?? coin, m.quote, m.baseExchangeSymbol);
  const feeStatus = pos.takerPctOverride != null ? "ok" : classifyFee(m.makerPct, m.takerPct);
  const takerUsed = pos.takerPctOverride != null ? pos.takerPctOverride : feeStatus === "ok" ? m.takerPct : null;
  if (m.fundingRate == null) exclusions.push("no_funding_rate");
  if (!iv) exclusions.push("interval_unknown");
  if (feeStatus === "not_reported") exclusions.push("fee_not_reported");
  if (feeStatus === "suspect_fraction") exclusions.push("fee_suspect");
  if (feeStatus === "missing") exclusions.push("fee_missing");
  if (m.outlier) exclusions.push("cmc_outlier");
  if (!(m.oiUsd && m.oiUsd > 0)) exclusions.push("no_open_interest");
  const ageMinutes = m.lastUpdated ? (now.getTime() - Date.parse(m.lastUpdated)) / 60_000 : null;
  if (ageMinutes != null && ageMinutes > staleMinutes) exclusions.push("stale");

  const fees = takerUsed != null ? feeCost(pos.sizeUsd, takerUsed) : null;
  const funding = m.fundingRate != null && iv ? fundingCost(pos.side, pos.sizeUsd, m.fundingRate, iv.hours, pos.holdHours) : null;
  return {
    market: m,
    intervalHours: iv?.hours ?? null,
    intervalSource: iv?.source ?? null,
    intervalBasis: iv?.basis ?? null,
    feeStatus,
    takerUsed,
    fees,
    funding,
    total: fees != null && funding != null ? fees + funding : null,
    annualisedFundingPct: m.fundingRate != null && iv ? annualisedPct(m.fundingRate, iv.hours) : null,
    ageMinutes,
    exclusions,
  };
}

export function buildBill(markets: VenueMarket[], coin: string, pos: PositionInput, opts: RankOptions = {}): Bill {
  const now = opts.now ?? new Date();
  const maxRanked = opts.maxRanked ?? 15;
  const minOi = opts.minOiUsd ?? 1_000_000;
  const costs = markets.map((m) => costVenue(m, coin, pos, now, opts.staleMinutes ?? 60, opts.intervalOf));
  const rankable = costs.filter((c) => c.exclusions.length === 0 && c.total != null);
  const unranked = costs.filter((c) => c.exclusions.length > 0 || c.total == null);
  const byOi = [...rankable].sort((a, b) => (b.market.oiUsd ?? 0) - (a.market.oiUsd ?? 0));
  const liquid = byOi.filter((c) => (c.market.oiUsd ?? 0) >= minOi).slice(0, maxRanked);
  const liquidSet = new Set(liquid);
  const thin = byOi.filter((c) => !liquidSet.has(c));
  const ranked = [...liquid].sort((a, b) => a.total! - b.total! || (b.market.oiUsd ?? 0) - (a.market.oiUsd ?? 0));
  const cheapest = ranked[0] ?? null;
  const priciest = ranked[ranked.length - 1] ?? null;
  return { ranked, thin, unranked, cheapest, priciest, spread: cheapest && priciest ? priciest.total! - cheapest.total! : null };
}

/** Pick one market per exchange: prefer stablecoin-margined, then highest open interest. */
export function onePerExchange(markets: VenueMarket[]): VenueMarket[] {
  const pref = (q: string) => (q === "USDT" ? 0 : q === "USDC" ? 1 : q === "USD" ? 2 : 3);
  const best = new Map<string, VenueMarket>();
  for (const m of markets) {
    const cur = best.get(m.exchangeSlug);
    if (!cur || pref(m.quote) < pref(cur.quote) || (pref(m.quote) === pref(cur.quote) && (m.oiUsd ?? 0) > (cur.oiUsd ?? 0))) best.set(m.exchangeSlug, m);
  }
  return [...best.values()];
}

export interface CrowdedSide {
  side: Side | null;
  longShare: number | null;
  totalUsd: number;
  window: "1h" | "4h" | "24h";
  sentence: string;
}

/** Plain-words crowded-side read from recent liquidations of a coin. */
export function crowdedSide(liq: { long: number; short: number }, window: CrowdedSide["window"], coin: string, threshold = 0.7): CrowdedSide {
  const total = liq.long + liq.short;
  if (!(total > 0)) return { side: null, longShare: null, totalUsd: 0, window, sentence: `No ${coin} liquidations recorded in the last ${window}.` };
  const longShare = liq.long / total;
  const usd = (x: number) => `$${x >= 1e6 ? `${(x / 1e6).toFixed(1)}M` : Math.round(x).toLocaleString("en-US")}`;
  if (longShare >= threshold)
    return { side: "long", longShare, totalUsd: total, window, sentence: `Longs are getting wiped out: ${Math.round(longShare * 100)}% of the ${usd(total)} in ${coin} liquidations over the last ${window} were longs.` };
  if (1 - longShare >= threshold)
    return { side: "short", longShare, totalUsd: total, window, sentence: `Shorts are getting squeezed: ${Math.round((1 - longShare) * 100)}% of the ${usd(total)} in ${coin} liquidations over the last ${window} were shorts.` };
  return { side: null, longShare, totalUsd: total, window, sentence: `Liquidations are balanced: ${Math.round(longShare * 100)}% longs, ${Math.round((1 - longShare) * 100)}% shorts of ${usd(total)} over the last ${window}.` };
}
