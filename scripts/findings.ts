/**
 * Recompute every finding from the raw archive and write it, with its inputs, to data/findings/.
 *
 *   npm run findings
 *
 * Inputs: data/archive/derivatives/*.jsonl.gz (hourly CMC snapshots), data/intervals/latest.json
 * (funding intervals from the venues' APIs), data/validation/*.json (our CMC vs venue check).
 * Code: lib/findings.ts (tested in tests/findings.test.ts). Output: data/findings/findings.json
 * (what /findings and the README show) and data/findings/headline-settlements.json (every
 * settlement behind the headline number).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { archiveFiles, loadSnapshots, readLines, type Snapshot } from "../lib/archive";
import {
  cheapestPersistence, feeIssues, fundingSpread, gapFreeStretches, holdingGap, longestStretch, LIQUID, likelyMismapped, median, missingFunding, settledFunding, venueSeries,
  type GapResult, type SpreadRow,
} from "../lib/findings";
import { intervalMix } from "../lib/intervals";
import type { PairRow } from "../lib/markets";
import { B_END, B_START, EX_END, EX_START, renderBlock, renderBudget, renderBudgetShort, renderExample, renderVerdict, V_END, V_START, renderSubmissionBlock, replaceBetween, replaceBlock, SUB_END, SUB_START, syncIssueCounts } from "../lib/readmeBlock";
import { INTERVALS } from "../lib/venues";

const OUT = join(process.cwd(), "data", "findings");
const SIZE = 1000;
const MAX_GAP_MIN = 70; // readings further apart than this break the gap-free stretch
const PLAN_CREDITS = 450_000; // monthly credits on the hackathon plan
const RUNS_PER_MONTH = 24 * 30.4375; // hourly
const SPREAD_MIN_HOURS = 24; // the spread finding needs at least a day of per-venue readings
const SPREAD_THRESHOLD_PCT = 10; // "% a year" threshold for finding 2, fixed before looking at the data
const FEATURED = [
  { id: 1, symbol: "BTC" },
  { id: 1027, symbol: "ETH" },
  { id: 5426, symbol: "SOL" },
];

const snaps = loadSnapshots(undefined, { slim: true });
if (snaps.length < 2) throw new Error("archive has fewer than 2 snapshots");
const last = snaps.at(-1)!;
const t = (s: Snapshot) => Date.parse(s.run);

// longest gap-free stretch at the end of the archive (readings at most 70 minutes apart)
// Holding costs and persistence use the archive's LONGEST gap-free stretch (readings at most
// MAX_GAP_MIN apart): a missed hour means a missed settlement, so windows never span a gap.
const times = snaps.map(t);
const stretches = gapFreeStretches(times, MAX_GAP_MIN * 60_000);
const [contIdx, contEndIdx] = longestStretch(times, stretches)!;
const contFrom = times[contIdx];
const contTo = times[contEndIdx];
const to = t(last);
// the market spread uses the latest stretch, from when per-venue recording began
const tailIdx = stretches.at(-1)![0];
const venueFromIdx = snaps.findIndex((s) => Object.keys(s.venuePairs).length > 0);
const venueStartIdx = venueFromIdx >= 0 ? Math.max(venueFromIdx, tailIdx) : snaps.length - 1;
const venueFrom = times[venueStartIdx];

// ---- 1. same position, different bill (BTC, ETH, SOL; long and short)
const holding: ReturnType<typeof holdingGap>[] = [];
const series = new Map(FEATURED.map((c) => [c.symbol, venueSeries(snaps, c, last.exchanges)]));
for (const c of FEATURED) for (const side of ["long", "short"] as const) holding.push(holdingGap(series.get(c.symbol)!, c.symbol, side, SIZE, contFrom, contTo));
const headline = [...holding].filter((h) => h.gap != null).sort((a, b) => b.gap! - a.gap!)[0] ?? null;

// ---- 2. spread across the market (every coin on the rankable venues, since per-venue recording began)
const recent = snaps.slice(venueStartIdx);
const coinIds = new Map<number, string>();
for (const rows of Object.values(last.venuePairs)) for (const p of rows) if (p.base_id != null && !coinIds.has(p.base_id)) coinIds.set(p.base_id, p.base ?? p.pair.split("/")[0]);
const spreads: SpreadRow[] = [];
for (const [id, symbol] of coinIds) {
  const r = fundingSpread(venueSeries(recent, { id, symbol }, last.exchanges), { id, symbol }, venueFrom, to);
  if (r) spreads.push(r);
}
spreads.sort((a, b) => b.spreadPct - a.spreadPct);
const over = spreads.filter((r) => r.spreadPct > SPREAD_THRESHOLD_PCT);

// ---- 3. persistence of the cheapest venue
const persistence = FEATURED.flatMap((c) => (["long", "short"] as const).map((side) => cheapestPersistence(series.get(c.symbol)!, c.symbol, side, contFrom, contTo)));
const marketPersistence = [...coinIds].map(([id, symbol]) => cheapestPersistence(venueSeries(recent, { id, symbol }, last.exchanges), symbol, "long", venueFrom, to)).filter((p) => p.hours >= 6);
const topShare = marketPersistence.map((p) => p.counts[0].hours / p.hours);

// ---- 4. issues in CMC's data (latest snapshot, full rows)
const latestFile = archiveFiles().at(-1)!;
const fullLatest = readLines(latestFile).filter((d) => d.run === last.run && d.ok);
const latestRows: PairRow[] = fullLatest.filter((d) => d.kind === "pairs" || d.kind === "venue_pairs").flatMap((d) => d.pairs);
const venueRows: PairRow[] = fullLatest.filter((d) => d.kind === "venue_pairs").flatMap((d) => d.pairs);
const validationFile = readdirSync(join(process.cwd(), "data", "validation")).filter((f) => f.startsWith("funding-check-") && f.endsWith(".json")).sort().at(-1)!;
const creditFile = readdirSync(join(process.cwd(), "data", "validation")).filter((f) => f.startsWith("credit-check-") && f.endsWith(".json")).sort().at(-1);
const creditCheck = creditFile ? JSON.parse(readFileSync(join(process.cwd(), "data", "validation", creditFile), "utf8")) : null;
const validation = JSON.parse(readFileSync(join(process.cwd(), "data", "validation", validationFile), "utf8"));
const mix = intervalMix(INTERVALS);
const mixTotals = Object.values(mix).reduce(
  (a, m) => {
    for (const [k, n] of Object.entries(m)) a[k] = (a[k] ?? 0) + n;
    return a;
  },
  {} as Record<string, number>,
);
const contracts = Object.values(mixTotals).reduce((a, b) => a + b, 0);
const liqExchange = fullLatest.find((d) => d.kind === "liq_exchange");
// credits of the latest archive run, from CMC's credit_count on each receipt
const creditsByKind: Record<string, number> = {};
for (const d of readLines(latestFile).filter((d) => d.run === last.run)) creditsByKind[d.kind] = (creditsByKind[d.kind] ?? 0) + (d.receipt?.credit_count ?? 0);
const creditsPerRun = Object.values(creditsByKind).reduce((a, b) => a + b, 0);

const dataIssues = {
  snapshot: last.run,
  fees: feeIssues(last.exchanges),
  missing_funding: missingFunding(latestRows.filter((p, i, a) => a.findIndex((q) => q.ex === p.ex && q.pair === p.pair) === i)),
  mismapped: likelyMismapped(venueRows),
  interval_not_reported: { contracts, mix: mixTotals, by_venue: mix, not_8h_share: contracts ? 1 - (mixTotals["8h"] ?? 0) / contracts : null, source: "data/intervals/latest.json" },
  validation: {
    file: `data/validation/${validationFile}`,
    rows: validation.rows.map((r: any) => ({ venue: r.venue, coin: r.coin, cmc: r.cmc_funding_rate, venue_rate: r.venue_rate, ratio: r.ratio_cmc_over_venue, error: r.error })),
  },
  liquidations_by_exchange: { venues: liqExchange?.rows?.length ?? null },
};

/** Skipped venues grouped by reason (counts, plus names for everything but "interval unknown"). */
function compactGap(g: GapResult) {
  const by: Record<string, string[]> = {};
  for (const s of g.skipped) (by[s.reason] ??= []).push(s.slug);
  const { skipped: _drop, ...rest } = g;
  return { ...rest, skipped: Object.fromEntries(Object.entries(by).map(([k, v]) => [k, k === "interval_unknown" ? { count: v.length } : { count: v.length, venues: v }])) };
}

// ---- write
mkdirSync(OUT, { recursive: true });
const findings = {
  generated_at: new Date().toISOString(),
  inputs: {
    archive: {
      files: archiveFiles().map((f) => f.replace(process.cwd() + "/", "")), snapshots: snaps.length, first_run: snaps[0].run, latest_run: last.run,
      credits_per_run: { run: last.run, total: creditsPerRun, by_kind: creditsByKind, plan_monthly: PLAN_CREDITS, runs_per_month: RUNS_PER_MONTH },
    },
    credit_check: creditCheck && { file: `data/validation/${creditFile}`, checked_at: creditCheck.checked_at, credits: creditCheck.credits, usage_before: creditCheck.usage_before, usage_after: creditCheck.usage_after },
    windows: {
      holding_and_persistence: {
        from: new Date(contFrom).toISOString(), to: snaps[contEndIdx].run, note: "the longest gap-free hourly stretch of the archive",
        // why it ends before the latest run: the next reading came more than MAX_GAP_MIN later
        next_run: contEndIdx < snaps.length - 1 ? snaps[contEndIdx + 1].run : null,
        gap_after_minutes: contEndIdx < snaps.length - 1 ? Math.round((times[contEndIdx + 1] - contTo) / 60_000) : null,
        // why it doesn't start at the archive's first run: the reading before it is more than 70 minutes earlier
        previous_run: contIdx > 0 ? snaps[contIdx - 1].run : null,
        gap_before_minutes: contIdx > 0 ? Math.round((contFrom - t(snaps[contIdx - 1])) / 60_000) : null,
        max_gap_minutes: MAX_GAP_MIN,
      },
      market_spread: { from: new Date(venueFrom).toISOString(), to: last.run, note: "the latest gap-free stretch since we began recording every perp on the 10 rankable venues", per_venue_recording_began: venueFromIdx >= 0 ? snaps[venueFromIdx].run : null },
    },
    size_usd: SIZE,
    liquid: LIQUID,
    spread_threshold_pct_a_year: SPREAD_THRESHOLD_PCT,
    intervals: { file: "data/intervals/latest.json", generated_at: INTERVALS.generated_at },
    code: ["lib/findings.ts", "scripts/findings.ts"],
  },
  method: [
    "Funding is replayed at each venue's settlement times (every 1h, 4h or 8h on the UTC clock, per contract, read from the venue's own API). For each settlement we use the last archived reading in the 60 minutes before it; our readings are taken a few minutes before each hour.",
    "A settlement with no reading in that hour is missing, not guessed. A venue needs 90% of its settlements; a few missing ones are scaled up from the ones we have.",
    `Liquid = average open interest of at least $${LIQUID.minOiUsd / 1e6}M and average 24h volume of at least $${LIQUID.minVolUsd / 1e6}M on that venue's market, a funding interval we can verify, and a taker fee CMC reports as a percent.`,
    "Fees = size x the venue's base taker fee (as reported to CMC) x 2, for opening and closing. Funding = sum over settlements of size x rate; longs pay positive rates, shorts pay negative ones.",
    "Each venue's market = its USDT pair, else USDC, else USD, else the one with the most open interest.",
  ],
  headline: headline && compactGap(headline),
  holding: holding.map(compactGap),
  spread: {
    hours: (to - venueFrom) / 3_600_000,
    min_hours: SPREAD_MIN_HOURS,
    since: new Date(venueFrom).toISOString(),
    coins_compared: spreads.length,
    over_threshold: over.length,
    median_spread_pct: median(spreads.map((r) => r.spreadPct)),
    top: spreads.slice(0, 25),
    all: spreads,
  },
  persistence: {
    featured: persistence,
    market: { coins: marketPersistence.length, median_top_share: median(topShare), median_changes: median(marketPersistence.map((p) => p.changes)), hours_median: median(marketPersistence.map((p) => p.hours)) },
  },
  data_issues: dataIssues,
};
writeFileSync(join(OUT, "findings.json"), JSON.stringify(findings, null, 1) + "\n");

// every settlement behind the headline
if (headline) {
  const vs = series.get(headline.coin)!;
  const evidence = [headline.cheapest!, headline.priciest!].map((c) => {
    const v = vs.find((x) => x.slug === c.slug)!;
    return { venue: c.name, pair: c.pair, interval_h: c.intervalH, ...settledFunding(v.points, c.intervalH, SIZE, contFrom, contTo) };
  });
  writeFileSync(join(OUT, "headline-settlements.json"), JSON.stringify({ coin: headline.coin, side: headline.side, size_usd: SIZE, from: headline.from, to: headline.to, venues: evidence }, null, 1) + "\n");
}

const f = (x: number | null | undefined) => (x == null ? "—" : `$${x.toFixed(2)}`);
console.log(`archive ${snaps.length} snapshots ${snaps[0].run} -> ${last.run}; longest gap-free ${new Date(contFrom).toISOString()} -> ${new Date(contTo).toISOString()}; stretches ${stretches.length}; spread from ${new Date(venueFrom).toISOString()}`);
for (const h of holding)
  console.log(`${h.coin} ${h.side.padEnd(5)} ${h.days.toFixed(2)}d venues ${h.venues.length}: gap ${f(h.gap)} = ${f(h.gapFunding)} funding + ${f(h.gapFees)} fees | cheapest ${h.cheapest?.name} ${f(h.cheapest?.total)} | priciest ${h.priciest?.name} ${f(h.priciest?.total)} | skipped ${Object.entries(compactGap(h).skipped).map(([k, v]) => `${k} ${v.count}`).join(", ")}`);
console.log(`spread: ${over.length} of ${spreads.length} coins > ${SPREAD_THRESHOLD_PCT}%/yr over ${((to - venueFrom) / 3.6e6).toFixed(1)}h; median ${median(spreads.map((r) => r.spreadPct))?.toFixed(1)}%/yr; top: ${spreads.slice(0, 5).map((r) => `${r.coin} ${r.spreadPct.toFixed(0)}% (${r.low.name}→${r.high.name})`).join("; ")}`);
for (const p of persistence) console.log(`persist ${p.coin} ${p.side}: ${p.counts.map((c) => `${c.name} ${c.hours}`).join(", ")} of ${p.hours}h; changes ${p.changes}`);
console.log(`market persistence: ${marketPersistence.length} coins, median top share ${median(topShare)?.toFixed(2)}, median changes ${median(marketPersistence.map((p) => p.changes))}`);
console.log(`issues: fees 0/0 ${dataIssues.fees.notReported.length}/${dataIssues.fees.total}, fraction ${dataIssues.fees.suspectFraction.length}, missing funding ${dataIssues.missing_funding.missing}/${dataIssues.missing_funding.markets}, mismapped ${dataIssues.mismapped.length}, not-8h share ${(dataIssues.interval_not_reported.not_8h_share! * 100).toFixed(0)}%`);

// README "What it found" block, rendered from the same file
const readmePath = join(process.cwd(), "README.md");
const readme = readFileSync(readmePath, "utf8");
let next = replaceBlock(readme, renderBlock(JSON.parse(JSON.stringify(findings))));
// worked example, from the inputs saved with docs/screenshots/calculator-desktop.png
const examplePath = join(process.cwd(), "docs", "screenshots", "calculator-desktop.json");
if (next != null) next = replaceBetween(next, renderBudget(JSON.parse(JSON.stringify(findings))), B_START, B_END) ?? next;
if (next != null && existsSync(examplePath)) {
  const ex = JSON.parse(readFileSync(examplePath, "utf8"));
  next = replaceBetween(next, renderExample(ex), EX_START, EX_END) ?? next;
  next = replaceBetween(next, renderVerdict(ex), V_START, V_END) ?? next;
}
if (next == null) console.log("README has no findings markers; not updated");
else if (next !== readme) {
  writeFileSync(readmePath, next);
  console.log("README findings block updated");
}

// SUBMISSION.md bullets, same source
const subPath = join(process.cwd(), "SUBMISSION.md");
const sub = readFileSync(subPath, "utf8");
let subNext = replaceBetween(sub, renderSubmissionBlock(JSON.parse(JSON.stringify(findings))), SUB_START, SUB_END);
if (subNext) subNext = replaceBetween(subNext, renderBudgetShort(JSON.parse(JSON.stringify(findings))), B_START, B_END) ?? subNext;
if (subNext && subNext !== sub) {
  writeFileSync(subPath, subNext);
  console.log("SUBMISSION findings updated");
}

// Hand-written copy that quotes the data-problem counts
for (const name of ["X-POST.md", "DEMO-SCRIPT.md"]) {
  const path = join(process.cwd(), name);
  if (!existsSync(path)) continue;
  const text = readFileSync(path, "utf8");
  const synced = syncIssueCounts(text, findings);
  if (synced !== text) {
    writeFileSync(path, synced);
    console.log(`${name} counts updated`);
  }
}
