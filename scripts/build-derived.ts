/**
 * Turn the raw hourly archive into the small files the site reads at request time
 * (data/derived/, not committed; rebuilt on every deploy by `npm run build`).
 *
 *   catalog.json         every coin with a perp on a rankable venue: id, symbol, venues, OI, history since
 *   series/<id>.json     last 72h of funding readings per venue (best stablecoin market)
 *   archive-stats.json   snapshots, calls, credits, failures, latest run's receipts
 *
 * The raw archive (data/archive/derivatives/*.jsonl.gz) stays the source of truth.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bestPerVenue, exchangeSymbolOf, loadSnapshots, marketsFor } from "../lib/archive";

const OUT = join(process.cwd(), "data", "derived");
const WINDOW_H = 72;

const snaps = loadSnapshots(undefined, { slim: true });
rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, "series"), { recursive: true });

// --- catalog: coins seen in any snapshot, with first-seen time; stats from the latest snapshot
type Cat = { id: number; symbol: string; first_seen: string; venues: number; oi_usd: number; archived_all_venues: boolean };
const cat = new Map<number, Cat>();
for (const s of snaps) {
  for (const [sym, id] of Object.entries(s.coinIds)) if (!cat.has(id)) cat.set(id, { id, symbol: sym, first_seen: s.run, venues: 0, oi_usd: 0, archived_all_venues: true });
  for (const [idStr, rows] of Object.entries(s.venuePairs)) {
    const id = Number(idStr);
    if (!cat.has(id) && rows.length) cat.set(id, { id, symbol: rows[0].base ?? rows[0].pair.split("/")[0], first_seen: s.run, venues: 0, oi_usd: 0, archived_all_venues: false });
  }
}
const last = snaps.at(-1);
if (last) {
  for (const c of cat.values()) {
    const best = bestPerVenue(marketsFor(last, c));
    c.venues = best.size;
    c.oi_usd = [...best.values()].reduce((a, p) => a + (p.oi_usd ?? 0), 0);
  }
}
const catalog = [...cat.values()].filter((c) => c.venues > 0).sort((a, b) => b.oi_usd - a.oi_usd);
writeFileSync(join(OUT, "catalog.json"), JSON.stringify({ built_at: new Date().toISOString(), latest_run: last?.run ?? null, coins: catalog }));

// --- series: last 72h per coin per venue
const cutoff = last ? Date.parse(last.run) - WINDOW_H * 3_600_000 : 0;
const recent = snaps.filter((s) => Date.parse(s.run) >= cutoff);
for (const c of catalog) {
  const venues: Record<string, { quote: string; xsym: string | null; points: [string, number][] }> = {};
  for (const s of recent)
    for (const [ex, p] of bestPerVenue(marketsFor(s, c))) {
      if (p.funding_rate == null) continue;
      (venues[ex] ??= { quote: p.quote, xsym: exchangeSymbolOf(p), points: [] }).points.push([s.run, p.funding_rate]);
    }
  writeFileSync(join(OUT, "series", `${c.id}.json`), JSON.stringify({ id: c.id, symbol: c.symbol, first_seen: c.first_seen, window_hours: WINDOW_H, venues }));
}

// --- archive stats for /receipts
const calls = snaps.flatMap((s) => s.receipts.map((r) => ({ ...r, run: s.run })));
const stats = {
  built_at: new Date().toISOString(),
  snapshots: snaps.length,
  first_run: snaps[0]?.run ?? null,
  latest_run: last?.run ?? null,
  calls: calls.length,
  credits: calls.reduce((a, r) => a + (r.receipt?.credit_count ?? 0), 0),
  failed: calls.filter((r) => !r.ok).map((r) => ({ run: r.run, endpoint: r.receipt.endpoint, params: r.receipt.params, http: r.receipt.http_status, message: r.receipt.error_message })),
  latest_credits: last ? last.receipts.reduce((a, r) => a + (r.receipt?.credit_count ?? 0), 0) : 0,
  latest_receipts: last?.receipts.map((r) => ({ kind: r.kind, key: r.coin ?? null, ok: r.ok, endpoint: r.receipt.endpoint, params: r.receipt.params, http: r.receipt.http_status, credits: r.receipt.credit_count, sha256: r.sha256 })) ?? [],
  coins: catalog.length,
  markets_latest: last ? Object.values(last.venuePairs).reduce((a, rows) => a + rows.length, 0) : 0,
};
writeFileSync(join(OUT, "archive-stats.json"), JSON.stringify(stats));
console.log(JSON.stringify({ snapshots: stats.snapshots, coins: catalog.length, series: catalog.length, markets_latest: stats.markets_latest, credits: stats.credits }));
