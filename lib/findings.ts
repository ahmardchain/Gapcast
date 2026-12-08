/**
 * Findings from our own hourly archive (CMC has no funding-rate history endpoint).
 * Pure functions: scripts/findings.ts loads the archive, calls these and writes
 * data/findings/findings.json; tests/findings.test.ts covers them.
 *
 * Settlement replay. Venues charge funding only at settlement times: every `interval` hours
 * on the UTC clock (00:00, 08:00, 16:00 for 8h; every 4h or 1h otherwise). The archive reads
 * every venue's current rate each hour a few minutes before the hour, so for each settlement
 * we take the last reading in the 60 minutes before it as the rate that was charged.
 * A settlement with no reading in that hour is counted as missing, not guessed.
 */
import { bestPerVenue, exchangeSymbolOf, marketsFor, type Snapshot } from "./archive";
import { feeCost, type Side } from "./cost";
import type { IntervalLookup } from "./intervals";
import type { ExchangeRow, PairRow } from "./markets";
import { classifyFee, intervalFor } from "./venues";

export interface Point {
  t: string;
  rate: number;
}

const H = 3_600_000;

/** Settlement times in (fromMs, toMs] for a venue that settles every `intervalH` hours on the UTC clock. */
export function settlementTimes(fromMs: number, toMs: number, intervalH: number): number[] {
  const step = intervalH * H;
  const out: number[] = [];
  for (let t = Math.floor(fromMs / step) * step + step; t <= toMs; t += step) out.push(t);
  return out;
}

export interface Settled {
  /** what a long paid in total (negative = a long was paid); a short gets the opposite */
  longPays: number;
  expected: number;
  covered: number;
  /** settlements with the rate used, for the evidence file */
  payments: { at: string; rate: number; read_at: string }[];
}

/** Funding settled between fromMs and toMs, from readings taken at most `maxLagMin` before each settlement. */
export function settledFunding(series: Point[], intervalH: number, sizeUsd: number, fromMs: number, toMs: number, maxLagMin = 60): Settled {
  const pts = [...series].sort((a, b) => Date.parse(a.t) - Date.parse(b.t));
  const times = settlementTimes(fromMs, toMs, intervalH);
  let longPays = 0;
  const payments: Settled["payments"] = [];
  let j = -1;
  for (const T of times) {
    while (j + 1 < pts.length && Date.parse(pts[j + 1].t) <= T) j++;
    if (j < 0) continue;
    const p = pts[j];
    if (T - Date.parse(p.t) > maxLagMin * 60_000) continue;
    longPays += sizeUsd * p.rate;
    payments.push({ at: new Date(T).toISOString(), rate: p.rate, read_at: p.t });
  }
  return { longPays, expected: times.length, covered: payments.length, payments };
}

export const sideSign = (side: Side) => (side === "long" ? 1 : -1);

// ---------------------------------------------------------------- venue series for one coin

export interface VenueSeries {
  slug: string;
  name: string;
  quote: string;
  xsym: string | null;
  interval: IntervalLookup | null;
  takerPct: number | null;
  feeOk: boolean;
  points: Point[];
  meanOiUsd: number;
  meanVolUsd: number;
}

export type IntervalOf = (slug: string, base: string, quote: string, xsym?: string | null) => IntervalLookup | null;

/** Each venue's best stablecoin market for a coin across snapshots, with its interval and fee. */
export function venueSeries(snaps: Snapshot[], coin: { id: number; symbol: string }, exchanges: ExchangeRow[], intervalOf: IntervalOf = intervalFor): VenueSeries[] {
  const ex = new Map(exchanges.map((e) => [e.slug, e]));
  const by = new Map<string, { rows: { t: string; p: PairRow }[] }>();
  for (const s of snaps) for (const [slug, p] of bestPerVenue(marketsFor(s, coin))) (by.get(slug) ?? by.set(slug, { rows: [] }).get(slug)!).rows.push({ t: s.run, p });
  const out: VenueSeries[] = [];
  for (const [slug, { rows }] of by) {
    const ref = rows.at(-1)!.p;
    const e = ex.get(slug);
    const withRate = rows.filter((r) => r.p.funding_rate != null);
    out.push({
      slug,
      name: e?.name ?? slug,
      quote: ref.quote,
      xsym: exchangeSymbolOf(ref),
      interval: intervalOf(slug, coin.symbol, ref.quote, exchangeSymbolOf(ref)),
      takerPct: e?.taker_fees ?? null,
      feeOk: e ? classifyFee(e.maker_fees, e.taker_fees) === "ok" : false,
      points: withRate.map((r) => ({ t: r.t, rate: r.p.funding_rate! })),
      meanOiUsd: rows.reduce((a, r) => a + (r.p.oi_usd ?? 0), 0) / rows.length,
      meanVolUsd: rows.reduce((a, r) => a + (r.p.vol_usd ?? 0), 0) / rows.length,
    });
  }
  return out;
}

// ---------------------------------------------------------------- liquid venues + holding cost

export interface Liquidity {
  minOiUsd: number;
  minVolUsd: number;
  minCoverage: number;
}
export const LIQUID: Liquidity = { minOiUsd: 10_000_000, minVolUsd: 10_000_000, minCoverage: 0.9 };

export interface VenueCostRealized {
  slug: string;
  name: string;
  pair: string;
  intervalH: number;
  intervalBasis: string;
  takerPct: number;
  meanOiUsd: number;
  meanVolUsd: number;
  settlements: number;
  expected: number;
  fees: number;
  funding: number; // for the side asked
  total: number;
  /** funding the side paid, as % a year of the position (negative = received) */
  annualPct: number;
}

export type Skip = "interval_unknown" | "fee_not_ok" | "thin" | "missing_settlements";

/** Realized cost of holding `side` on each liquid venue over [fromMs, toMs]; skipped venues with the reason. */
export function realizedCosts(vs: VenueSeries[], side: Side, sizeUsd: number, fromMs: number, toMs: number, liq: Liquidity = LIQUID) {
  const costs: VenueCostRealized[] = [];
  const skipped: { slug: string; reason: Skip }[] = [];
  for (const v of vs) {
    if (!v.interval) { skipped.push({ slug: v.slug, reason: "interval_unknown" }); continue; }
    if (!v.feeOk || v.takerPct == null) { skipped.push({ slug: v.slug, reason: "fee_not_ok" }); continue; }
    if (v.meanOiUsd < liq.minOiUsd || v.meanVolUsd < liq.minVolUsd) { skipped.push({ slug: v.slug, reason: "thin" }); continue; }
    const st = settledFunding(v.points, v.interval.hours, sizeUsd, fromMs, toMs);
    if (!st.expected || st.covered / st.expected < liq.minCoverage) { skipped.push({ slug: v.slug, reason: "missing_settlements" }); continue; }
    // scale to the full window when a few settlements are missing (coverage >= minCoverage)
    const longPays = st.longPays * (st.expected / st.covered);
    const funding = sideSign(side) * longPays;
    const fees = feeCost(sizeUsd, v.takerPct);
    const hours = (toMs - fromMs) / H;
    costs.push({
      slug: v.slug, name: v.name, pair: `${v.xsym ?? "?"}/${v.quote}`, intervalH: v.interval.hours, intervalBasis: v.interval.basis, takerPct: v.takerPct,
      meanOiUsd: v.meanOiUsd, meanVolUsd: v.meanVolUsd, settlements: st.covered, expected: st.expected,
      fees, funding, total: fees + funding, annualPct: (funding / sizeUsd) * (8760 / hours) * 100,
    });
  }
  costs.sort((a, b) => a.total - b.total);
  return { costs, skipped };
}

// ---------------------------------------------------------------- finding 1: same position, different bill

export interface GapResult {
  coin: string;
  side: Side;
  sizeUsd: number;
  from: string;
  to: string;
  days: number;
  venues: VenueCostRealized[];
  skipped: { slug: string; reason: Skip }[];
  cheapest: VenueCostRealized | null;
  priciest: VenueCostRealized | null;
  gap: number | null;
  gapFunding: number | null;
  gapFees: number | null;
}

export function holdingGap(vs: VenueSeries[], coin: string, side: Side, sizeUsd: number, fromMs: number, toMs: number, liq: Liquidity = LIQUID): GapResult & { framing: GapFraming | null } {
  const { costs, skipped } = realizedCosts(vs, side, sizeUsd, fromMs, toMs, liq);
  const cheapest = costs[0] ?? null;
  const priciest = costs.length > 1 ? costs.at(-1)! : null;
  const g: GapResult = {
    coin, side, sizeUsd, from: new Date(fromMs).toISOString(), to: new Date(toMs).toISOString(), days: (toMs - fromMs) / (24 * H),
    venues: costs, skipped, cheapest, priciest,
    gap: cheapest && priciest ? priciest.total - cheapest.total : null,
    gapFunding: cheapest && priciest ? priciest.funding - cheapest.funding : null,
    gapFees: cheapest && priciest ? priciest.fees - cheapest.fees : null,
  };
  return { ...g, framing: gapFraming(g) };
}

/** Example leverage for "share of margin"; an illustration, not a recommendation. */
export const EXAMPLE_LEVERAGE = 10;

export interface GapFraming {
  hours: number;
  /** both_charged: both totals > 0; one_paid: the cheap venue paid, the dear one charged; both_paid: both totals <= 0 */
  signs: "both_charged" | "one_paid" | "both_paid";
  /** priciest total ÷ cheapest total, only when both are positive */
  ratio: number | null;
  /** funding gap ÷ size × 8,760 ÷ hours in the window, in % */
  fundingGapAnnualPct: number;
  settlements: { priciest: number; cheapest: number };
  leverage: number;
  /** gap ÷ (size ÷ leverage), in % */
  marginSharePct: number;
}

/** Three ways to read a gap: how many times more, the funding gap as a yearly rate, and its share of margin at an example leverage. */
export function gapFraming(g: GapResult, leverage = EXAMPLE_LEVERAGE): GapFraming | null {
  if (!g.cheapest || !g.priciest || g.gap == null || g.gapFunding == null) return null;
  const hours = (Date.parse(g.to) - Date.parse(g.from)) / H;
  if (!(hours > 0)) return null;
  const lo = g.cheapest.total, hi = g.priciest.total;
  const signs = lo > 0 && hi > 0 ? "both_charged" : lo <= 0 && hi > 0 ? "one_paid" : hi <= 0 ? "both_paid" : "both_charged";
  return {
    hours,
    signs,
    ratio: lo > 0 && hi > 0 ? hi / lo : null,
    fundingGapAnnualPct: (g.gapFunding / g.sizeUsd) * (8760 / hours) * 100,
    settlements: { priciest: g.priciest.settlements, cheapest: g.cheapest.settlements },
    leverage,
    marginSharePct: (g.gap / (g.sizeUsd / leverage)) * 100,
  };
}

// ---------------------------------------------------------------- finding 2: spread across the market

export interface SpreadRow {
  coin: string;
  id: number;
  venues: number;
  low: { name: string; annualPct: number };
  high: { name: string; annualPct: number };
  spreadPct: number; // high - low, % a year
}

/** Funding spread (% a year, realized) between the cheapest and dearest liquid venue for a long. */
export function fundingSpread(vs: VenueSeries[], coin: { id: number; symbol: string }, fromMs: number, toMs: number, liq: Liquidity = LIQUID): SpreadRow | null {
  const { costs } = realizedCosts(vs, "long", 1000, fromMs, toMs, liq);
  if (costs.length < 2) return null;
  const byFunding = [...costs].sort((a, b) => a.annualPct - b.annualPct);
  const lo = byFunding[0], hi = byFunding.at(-1)!;
  return { coin: coin.symbol, id: coin.id, venues: costs.length, low: { name: lo.name, annualPct: lo.annualPct }, high: { name: hi.name, annualPct: hi.annualPct }, spreadPct: hi.annualPct - lo.annualPct };
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// ---------------------------------------------------------------- finding 3: does the cheapest venue stay cheapest?

export interface Persistence {
  coin: string;
  side: Side;
  hours: number; // hourly readings compared
  counts: { name: string; hours: number }[]; // cheapest-venue counts, most first
  changes: number; // times the cheapest venue changed between consecutive readings
}

/**
 * At each hourly reading, which liquid venue had the cheapest current rate for `side`
 * (rates put on an 8h basis so 1h, 4h and 8h venues compare)? Fees are left out: they don't
 * change hour to hour, so this isolates whether the funding ranking is stable.
 */
export function cheapestPersistence(vs: VenueSeries[], coin: string, side: Side, fromMs: number, toMs: number, liq: Liquidity = LIQUID): Persistence {
  const ok = vs.filter((v) => v.interval && v.feeOk && v.meanOiUsd >= liq.minOiUsd && v.meanVolUsd >= liq.minVolUsd);
  const times = [...new Set(ok.flatMap((v) => v.points.map((p) => p.t)))].filter((t) => Date.parse(t) >= fromMs && Date.parse(t) <= toMs).sort();
  const idx = new Map(ok.map((v) => [v.slug, new Map(v.points.map((p) => [p.t, p.rate]))]));
  const counts = new Map<string, number>();
  let prev: string | null = null;
  let changes = 0;
  let n = 0;
  for (const t of times) {
    let best: { name: string; cost: number } | null = null;
    let present = 0;
    for (const v of ok) {
      const r = idx.get(v.slug)!.get(t);
      if (r == null) continue;
      present++;
      const cost = sideSign(side) * r * (8 / v.interval!.hours);
      if (!best || cost < best.cost) best = { name: v.name, cost };
    }
    if (!best || present < 2) continue;
    n++;
    counts.set(best.name, (counts.get(best.name) ?? 0) + 1);
    if (prev && prev !== best.name) changes++;
    prev = best.name;
  }
  return { coin, side, hours: n, counts: [...counts].map(([name, hours]) => ({ name, hours })).sort((a, b) => b.hours - a.hours), changes };
}

// ---------------------------------------------------------------- finding 4: issues in CMC's data

export interface FeeIssue {
  slug: string;
  name: string;
  maker: number | null;
  taker: number | null;
  oiUsd: number | null;
}

export function feeIssues(exchanges: ExchangeRow[]) {
  const by = (k: string) => exchanges.filter((e) => classifyFee(e.maker_fees, e.taker_fees) === k).map((e) => ({ slug: e.slug, name: e.name, maker: e.maker_fees, taker: e.taker_fees, oiUsd: e.oi_usd })).sort((a, b) => (b.oiUsd ?? 0) - (a.oiUsd ?? 0));
  return { total: exchanges.length, notReported: by("not_reported"), suspectFraction: by("suspect_fraction"), missing: by("missing") };
}

/** Perp markets with no funding rate, grouped by venue (most first). */
export function missingFunding(rows: PairRow[]) {
  const by = new Map<string, { missing: number; total: number; oiUsd: number }>();
  for (const p of rows) {
    const v = by.get(p.ex) ?? { missing: 0, total: 0, oiUsd: 0 };
    v.total++;
    if (p.funding_rate == null) { v.missing++; v.oiUsd += p.oi_usd ?? 0; }
    by.set(p.ex, v);
  }
  const venues = [...by].map(([slug, v]) => ({ slug, ...v })).filter((v) => v.missing > 0).sort((a, b) => b.missing - a.missing);
  return { markets: rows.length, missing: venues.reduce((a, v) => a + v.missing, 0), venues };
}

export interface Mismap {
  venue: string;
  pair: string;
  mappedId: number;
  expectedId: number;
  symbol: string;
  price: number;
  referencePrice: number;
  oiUsd: number;
}

/**
 * Markets whose base symbol and price match one coin but which CMC maps to a different coin id.
 * The expected id for a symbol is the one carrying the most open interest across venues; a row
 * counts only if its price is within `tol` of that coin's median price (so genuinely different
 * coins that share a ticker are not flagged).
 */
export function likelyMismapped(rows: PairRow[], tol = 0.03, minOiUsd = 1_000_000): Mismap[] {
  const bySym = new Map<string, PairRow[]>();
  for (const p of rows) if (p.base && p.base_id != null && p.price) (bySym.get(p.base.toUpperCase()) ?? bySym.set(p.base.toUpperCase(), []).get(p.base.toUpperCase())!).push(p);
  const out: Mismap[] = [];
  for (const [sym, ps] of bySym) {
    const oiById = new Map<number, number>();
    for (const p of ps) oiById.set(p.base_id!, (oiById.get(p.base_id!) ?? 0) + (p.oi_usd ?? 0));
    if (oiById.size < 2) continue;
    const expectedId = [...oiById].sort((a, b) => b[1] - a[1])[0][0];
    const ref = median(ps.filter((p) => p.base_id === expectedId).map((p) => p.price!));
    if (!ref) continue;
    for (const p of ps)
      if (p.base_id !== expectedId && (p.oi_usd ?? 0) >= minOiUsd && Math.abs(p.price! / ref - 1) <= tol)
        out.push({ venue: p.ex, pair: p.pair, mappedId: p.base_id!, expectedId, symbol: sym, price: p.price!, referencePrice: ref, oiUsd: p.oi_usd ?? 0 });
  }
  return out.sort((a, b) => b.oiUsd - a.oiUsd);
}

// ---------------------------------------------------------------- archive windows

/** Index ranges [first, last] of runs whose consecutive readings are at most `maxGapMs` apart. */
export function gapFreeStretches(times: number[], maxGapMs: number): [number, number][] {
  const out: [number, number][] = [];
  let start = 0;
  for (let i = 1; i <= times.length; i++) {
    if (i === times.length || times[i] - times[i - 1] > maxGapMs) {
      if (times.length) out.push([start, i - 1]);
      start = i;
    }
  }
  return out;
}

/** The longest stretch by duration; on a tie, the later one. */
export function longestStretch(times: number[], stretches: [number, number][]): [number, number] | null {
  let best: [number, number] | null = null;
  for (const r of stretches) if (!best || times[r[1]] - times[r[0]] >= times[best[1]] - times[best[0]]) best = r;
  return best;
}
