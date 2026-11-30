/**
 * Off-hours scoring. Pure functions, no AI. The code decides; any LLM only explains.
 *
 * Per period:
 *   predicted = LAST_OFF / CLOSE - 1
 *   actual    = FIRST   / CLOSE - 1
 *   gapError  = |LAST_OFF - FIRST| / CLOSE
 *   signed    = (LAST_OFF - FIRST) / CLOSE        (bias: + means the token overshot)
 *   naiveErr  = |FIRST - CLOSE| / CLOSE           ("nothing changed" baseline)
 * Aggregate:
 *   skill = 1 - sum(gapError) / sum(naiveErr)     (> 0: the off-hours price told you something)
 */
import { CONFIG, type Config } from "./config";
import type { OffHoursPeriod, PeriodType } from "./calendar";

export type PriceLookup = (isoHour: string) => number | undefined;

export interface CorporateAction {
  symbol: string;
  /** ET date of the first session the action applies to (ex-date / split effective date) */
  date: string;
  type: "split" | "reverse_split" | "ex_dividend";
  note?: string;
}

export type PeriodStatus = "scored" | "missing" | "excluded";

export interface PeriodResult {
  period: OffHoursPeriod;
  status: PeriodStatus;
  reason?: string;
  close?: number;
  lastOff?: number;
  first?: number;
  predicted?: number;
  actual?: number;
  gapError?: number;
  signedError?: number;
  naiveError?: number;
  direction?: "hit" | "miss" | "flat";
}

export function sign(x: number, flat: number): -1 | 0 | 1 {
  if (!Number.isFinite(x)) throw new Error("non-finite move");
  if (Math.abs(x) < flat) return 0;
  return x > 0 ? 1 : -1;
}

const SPLIT_FACTORS = [2, 3, 4, 5, 8, 10, 15, 20, 25, 50, 100];

/** "split 1:2"-style label if `ratio` (new/old price) is within `tol` of a split ratio. */
export function splitLike(ratio: number, tol: number): string | null {
  if (!(ratio > 0)) return null;
  for (const f of SPLIT_FACTORS) {
    if (Math.abs(ratio * f - 1) <= tol) return `split ${f}-for-1`;
    if (Math.abs(ratio / f - 1) <= tol) return `reverse split 1-for-${f}`;
  }
  return null;
}

export function evaluatePeriod(
  period: OffHoursPeriod,
  price: PriceLookup,
  opts: { symbol?: string; actions?: CorporateAction[]; config?: Config } = {},
): PeriodResult {
  const cfg = opts.config ?? CONFIG;
  const action = (opts.actions ?? []).find(
    (a) => (!opts.symbol || a.symbol.toUpperCase() === opts.symbol.toUpperCase()) && a.date === period.openDay,
  );
  if (action) return { period, status: "excluded", reason: `${action.type.replace("_", "-")} on ${action.date}${action.note ? ` (${action.note})` : ""}` };

  const close = price(period.closeAt);
  const lastOff = price(period.lastOffAt);
  const first = price(period.firstAt);
  const missing = [close === undefined && "close", lastOff === undefined && "last off-hours", first === undefined && "first hour"].filter(Boolean);
  if (missing.length) return { period, status: "missing", reason: `no ${missing.join(", ")} point`, close, lastOff, first };
  for (const v of [close!, lastOff!, first!]) {
    if (!(v > 0) || !Number.isFinite(v)) return { period, status: "missing", reason: "non-positive or invalid price", close, lastOff, first };
  }

  // A token whose price does not move across the open cannot tell us where the stock opened:
  // LAST OFF-HOURS == FIRST HOUR == the hour after means a frozen feed, not a perfect forecast.
  const after = price(new Date(Date.parse(period.firstAt) + 3_600_000).toISOString());
  if (lastOff === first && (after === undefined || after === first)) {
    return { period, status: "excluded", reason: "token price frozen across the open (stale feed)", close, lastOff, first };
  }

  const predicted = lastOff! / close! - 1;
  const actual = first! / close! - 1;
  const split = splitLike(first! / close!, cfg.splitRatioTolerance);
  if (split) {
    return { period, status: "excluded", reason: `suspected ${split} (${(actual * 100).toFixed(1)}% close-to-open move)`, close, lastOff, first, predicted, actual };
  }
  const sp = sign(predicted, cfg.flatThreshold);
  const sa = sign(actual, cfg.flatThreshold);
  const direction = sp === 0 || sa === 0 ? "flat" : sp === sa ? "hit" : "miss";
  return {
    period,
    status: "scored",
    close,
    lastOff,
    first,
    predicted,
    actual,
    gapError: Math.abs(lastOff! - first!) / close!,
    signedError: (lastOff! - first!) / close!,
    naiveError: Math.abs(first! - close!) / close!,
    direction,
  };
}

export type Verdict = "Signal" | "Weak" | "Noise";

export interface Score {
  n: number;
  hits: number;
  misses: number;
  flats: number;
  /** hits / (hits + misses); null if no directional periods */
  hitRate: number | null;
  meanGapError: number | null;
  meanNaiveError: number | null;
  bias: number | null;
  skill: number | null;
  verdict: Verdict;
  verdictReason: string;
  missing: number;
  excluded: number;
}

export function verdictFor(n: number, skill: number | null, hitRate: number | null, cfg: Config = CONFIG): { verdict: Verdict; reason: string } {
  if (n < cfg.minN) return { verdict: "Noise", reason: `n=${n} < ${cfg.minN}` };
  if (skill === null || hitRate === null) return { verdict: "Noise", reason: "skill or hit rate undefined" };
  if (skill >= cfg.signalSkill && hitRate >= cfg.signalHitRate) return { verdict: "Signal", reason: `skill ${skill.toFixed(2)} >= ${cfg.signalSkill} and hit rate ${(hitRate * 100).toFixed(0)}% >= ${cfg.signalHitRate * 100}%` };
  if (skill > cfg.weakSkill && hitRate >= cfg.weakHitRate) return { verdict: "Weak", reason: `skill ${skill.toFixed(2)} > ${cfg.weakSkill} and hit rate ${(hitRate * 100).toFixed(0)}% >= ${cfg.weakHitRate * 100}%` };
  return { verdict: "Noise", reason: `skill ${skill.toFixed(2)}, hit rate ${(hitRate * 100).toFixed(0)}% below Weak thresholds` };
}

export function aggregate(results: PeriodResult[], cfg: Config = CONFIG): Score {
  const scored = results.filter((r) => r.status === "scored");
  const n = scored.length;
  const hits = scored.filter((r) => r.direction === "hit").length;
  const misses = scored.filter((r) => r.direction === "miss").length;
  const flats = scored.filter((r) => r.direction === "flat").length;
  const sum = (f: (r: PeriodResult) => number) => scored.reduce((s, r) => s + f(r), 0);
  const gap = sum((r) => r.gapError!);
  const naive = sum((r) => r.naiveError!);
  const hitRate = hits + misses ? hits / (hits + misses) : null;
  const skill = n && naive > 0 ? 1 - gap / naive : null;
  const v = verdictFor(n, skill, hitRate, cfg);
  return {
    n,
    hits,
    misses,
    flats,
    hitRate,
    meanGapError: n ? gap / n : null,
    meanNaiveError: n ? naive / n : null,
    bias: n ? sum((r) => r.signedError!) / n : null,
    skill,
    verdict: v.verdict,
    verdictReason: v.reason,
    missing: results.filter((r) => r.status === "missing").length,
    excluded: results.filter((r) => r.status === "excluded").length,
  };
}

export interface ScoreBreakdown {
  combined: Score;
  byType: Record<PeriodType, Score>;
}

export function scoreBreakdown(results: PeriodResult[], cfg: Config = CONFIG): ScoreBreakdown {
  const of = (t: PeriodType) => aggregate(results.filter((r) => r.period.type === t), cfg);
  return { combined: aggregate(results, cfg), byType: { overnight: of("overnight"), weekend: of("weekend"), holiday: of("holiday") } };
}

/** Build a lookup from archive points ([iso, price, ...]). */
export function lookupFromPoints(points: [string, number, ...unknown[]][]): PriceLookup {
  const m = new Map<string, number>();
  for (const p of points) m.set(new Date(p[0]).toISOString(), p[1]);
  return (iso) => m.get(new Date(iso).toISOString());
}

/** Rank by skill (desc), Noise / null last, ties broken by n then label. */
export function rankBySkill<T extends { label: string; score: Score }>(rows: T[]): T[] {
  const rank = (s: Score) => (s.verdict === "Noise" || s.skill === null ? 1 : 0);
  return [...rows].sort(
    (a, b) => rank(a.score) - rank(b.score) || (b.score.skill ?? -Infinity) - (a.score.skill ?? -Infinity) || b.score.n - a.score.n || a.label.localeCompare(b.label),
  );
}

export type ConfidenceLevel = "high" | "medium" | "low";

export interface ConfidenceInput {
  /** tokenized 24h volume (USD) at the last off-hours point */
  offHoursVolumeUsd?: number | null;
  /** hours the off-hours price has been unchanged */
  unchangedHours?: number | null;
  dexThin?: boolean;
  liquidityPulled?: boolean;
  securityFailed?: boolean;
}

/** Confidence never changes the verdict; it only labels how much to trust tonight's price. */
export function confidence(input: ConfidenceInput, cfg: Config = CONFIG): { level: ConfidenceLevel; reasons: string[] } {
  const reasons: string[] = [];
  let severe = 0;
  if (input.offHoursVolumeUsd == null) reasons.push("no volume data");
  else if (input.offHoursVolumeUsd < cfg.lowVolumeUsd) reasons.push(`low tokenized volume ($${Math.round(input.offHoursVolumeUsd).toLocaleString("en-US")} 24h)`);
  if (input.unchangedHours != null && input.unchangedHours >= cfg.staleHours) {
    reasons.push(`stale price (unchanged ${input.unchangedHours}h)`);
    severe++;
  }
  if (input.dexThin) reasons.push("thin DEX trading");
  if (input.liquidityPulled) {
    reasons.push("liquidity pulled");
    severe++;
  }
  if (input.securityFailed) {
    reasons.push("failed security check");
    severe++;
  }
  const level: ConfidenceLevel = severe > 0 || reasons.length >= 2 ? "low" : reasons.length === 1 ? "medium" : "high";
  return { level, reasons };
}
