/**
 * Realized holding cost from our own hourly archive (CMC has no funding history endpoint).
 *
 * Method: between two consecutive snapshots we assume the earlier snapshot's rate applied for
 * the elapsed time, so funding accrued = size × rate × (Δhours / intervalHours). Fees are
 * taker on open and close at the venue's CMC base rate. Sign: long pays positive funding.
 */
import type { Snapshot } from "./archive";
import { feeCost, type Side } from "./cost";
import type { PairRow } from "./markets";
import { classifyFee, intervalFor } from "./venues";

export interface Point {
  t: string;
  rate: number;
}

export function realizedFunding(series: Point[], intervalHours: number, side: Side, sizeUsd: number): number {
  let longPays = 0;
  for (let i = 0; i + 1 < series.length; i++) {
    const dh = (Date.parse(series[i + 1].t) - Date.parse(series[i].t)) / 3_600_000;
    if (dh <= 0) continue;
    longPays += sizeUsd * series[i].rate * (dh / intervalHours);
  }
  return side === "long" ? longPays : -longPays;
}

export interface VenueRealized {
  slug: string;
  name: string;
  meanOiUsd: number;
  coverage: number; // share of snapshots with a rate
  fees: number;
  funding: number;
  total: number;
}

export interface CoinSideResult {
  coin: string;
  side: Side;
  hours: number;
  venues: VenueRealized[]; // cheapest first
  cheapest: VenueRealized | null;
  priciest: VenueRealized | null;
  gap: number | null;
}

const pref = (q: string) => (q === "USDT" ? 0 : q === "USDC" ? 1 : q === "USD" ? 2 : 3);

function bestPair(rows: PairRow[], ex: string): PairRow | undefined {
  let best: PairRow | undefined;
  for (const p of rows) if (p.ex === ex && (!best || pref(p.quote) < pref(best.quote) || (pref(p.quote) === pref(best.quote) && (p.oi_usd ?? 0) > (best.oi_usd ?? 0)))) best = p;
  return best;
}

export interface FindingOptions {
  sizeUsd?: number;
  minOiUsd?: number; // both venues must have at least this mean open interest
  maxOiRatio?: number; // "similar liquidity": larger OI / smaller OI ≤ this
  minCoverage?: number;
}

export function realizedForCoin(snaps: Snapshot[], coin: string, side: Side, opts: FindingOptions = {}): CoinSideResult {
  const size = opts.sizeUsd ?? 1000;
  const minOi = opts.minOiUsd ?? 50_000_000;
  const minCov = opts.minCoverage ?? 0.8;
  const hours = snaps.length > 1 ? (Date.parse(snaps.at(-1)!.run) - Date.parse(snaps[0].run)) / 3_600_000 : 0;
  const last = snaps.at(-1);
  const exchanges = new Map((last?.exchanges ?? []).map((e) => [e.slug, e]));
  const slugs = new Set<string>();
  for (const s of snaps) for (const p of s.pairs[coin] ?? []) slugs.add(p.ex);

  const venues: VenueRealized[] = [];
  for (const slug of slugs) {
    let ref: PairRow | null = null;
    for (const s of snaps) ref = bestPair(s.pairs[coin] ?? [], slug) ?? ref;
    const iv = ref ? intervalFor(slug, coin, ref.quote, ref.base_xsym) : null;
    const ex = exchanges.get(slug);
    if (!iv || !ex || classifyFee(ex.maker_fees, ex.taker_fees) !== "ok") continue;
    const series: Point[] = [];
    let oiSum = 0;
    for (const s of snaps) {
      const p = bestPair(s.pairs[coin] ?? [], slug);
      if (p?.funding_rate != null) {
        series.push({ t: s.run, rate: p.funding_rate });
        oiSum += p.oi_usd ?? 0;
      }
    }
    const coverage = snaps.length ? series.length / snaps.length : 0;
    if (series.length < 2 || coverage < minCov) continue;
    const meanOiUsd = oiSum / series.length;
    if (meanOiUsd < minOi) continue;
    const fees = feeCost(size, ex.taker_fees!);
    const funding = realizedFunding(series, iv.hours, side, size);
    venues.push({ slug, name: ex.name, meanOiUsd, coverage, fees, funding, total: fees + funding });
  }
  venues.sort((a, b) => a.total - b.total);

  // biggest gap among pairs of venues with similar liquidity
  const ratio = opts.maxOiRatio ?? 10;
  let cheapest: VenueRealized | null = null;
  let priciest: VenueRealized | null = null;
  for (let i = 0; i < venues.length; i++)
    for (let j = venues.length - 1; j > i; j--) {
      const a = venues[i], b = venues[j];
      const r = Math.max(a.meanOiUsd, b.meanOiUsd) / Math.min(a.meanOiUsd, b.meanOiUsd);
      if (r > ratio) continue;
      if (!cheapest || b.total - a.total > priciest!.total - cheapest.total) [cheapest, priciest] = [a, b];
    }
  return { coin, side, hours, venues, cheapest, priciest, gap: cheapest && priciest ? priciest.total - cheapest.total : null };
}

export function headline(snaps: Snapshot[], coins: string[], opts: FindingOptions = {}): CoinSideResult | null {
  let best: CoinSideResult | null = null;
  for (const coin of coins)
    for (const side of ["long", "short"] as Side[]) {
      const r = realizedForCoin(snaps, coin, side, opts);
      if (r.gap != null && (!best || r.gap > best.gap!)) best = r;
    }
  return best;
}
