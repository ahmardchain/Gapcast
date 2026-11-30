/**
 * Score every archived wrapper token's off-hours price (per-wrapper view).
 *   npm run score:wrappers  -> data/scores/wrappers.json + console summary
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { periodsBetween } from "../lib/calendar";
import { evaluatePeriod, lookupFromPoints, rankBySkill, scoreBreakdown, type CorporateAction } from "../lib/score";
import type { ArchiveSeries } from "../lib/archive";

const DATA = join(process.cwd(), "data");
const dir = join(DATA, "archive", "wrappers");
const actionsFile = join(DATA, "corporate-actions.json");
const actions: CorporateAction[] = existsSync(actionsFile) ? JSON.parse(readFileSync(actionsFile, "utf8")) : [];

const rows = [];
for (const f of readdirSync(dir).filter((x) => x.endsWith(".json"))) {
  const s: ArchiveSeries = JSON.parse(readFileSync(join(dir, f), "utf8"));
  if (s.points.length < 2) continue;
  const periods = periodsBetween(s.points[0][0], s.points[s.points.length - 1][0]);
  const price = lookupFromPoints(s.points as any);
  const rwaSymbol = String(s.meta.rwa_symbol ?? "");
  const results = periods.map((p) => evaluatePeriod(p, price, { symbol: rwaSymbol, actions }));
  const b = scoreBreakdown(results);
  rows.push({
    label: s.symbol,
    crypto_id: s.id,
    rwa_symbol: rwaSymbol,
    issuer: s.meta.issuer_name,
    score: b.combined,
    byType: b.byType,
    excluded: results.filter((r) => r.status === "excluded").map((r) => ({ id: r.period.id, reason: r.reason })),
  });
}
const ranked = rankBySkill(rows);
mkdirSync(join(DATA, "scores"), { recursive: true });
writeFileSync(join(DATA, "scores", "wrappers.json"), JSON.stringify({ generated_at: new Date().toISOString(), rows: ranked }, null, 1) + "\n");

const pct = (x: number | null) => (x === null ? "—" : `${(x * 100).toFixed(1)}%`);
console.table(
  ranked.slice(0, 40).map((r) => ({
    wrapper: r.label,
    stock: r.rwa_symbol,
    issuer: r.issuer,
    n: r.score.n,
    hit: pct(r.score.hitRate),
    skill: r.score.skill?.toFixed(2) ?? "—",
    gapErr: pct(r.score.meanGapError),
    naive: pct(r.score.meanNaiveError),
    bias: pct(r.score.bias),
    verdict: r.score.verdict,
    excl: r.score.excluded,
    miss: r.score.missing,
  })),
);
const v = (k: string) => ranked.filter((r) => r.score.verdict === k).length;
console.log(`wrappers scored: ${ranked.length}; Signal ${v("Signal")}, Weak ${v("Weak")}, Noise ${v("Noise")}; n>=15: ${ranked.filter((r) => r.score.n >= 15).length}`);
