/**
 * Fetch per-contract funding intervals from each venue's public API and write
 * data/intervals/latest.json (plus a dated copy). A venue that fails keeps its previous
 * entries, marked with the error, so one outage never wipes the table.
 *
 *   npm run intervals            # always fetch
 *   npm run intervals -- --daily # skip if today's table already exists (used by the hourly job)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { INTERVAL_SOURCES, intervalMix, parseVenueIntervals, type IntervalTable } from "../lib/intervals";

const dir = join(process.cwd(), "data", "intervals");
const latest = join(dir, "latest.json");
const today = new Date().toISOString().slice(0, 10);

async function main() {
  mkdirSync(dir, { recursive: true });
  const prev: IntervalTable | null = existsSync(latest) ? JSON.parse(readFileSync(latest, "utf8")) : null;
  if (process.argv.includes("--daily") && prev?.generated_at?.startsWith(today)) {
    console.log(JSON.stringify({ skipped: true, generated_at: prev.generated_at }));
    return;
  }
  const table: IntervalTable = { generated_at: new Date().toISOString(), venues: {} };
  for (const [slug, url] of Object.entries(INTERVAL_SOURCES)) {
    try {
      const res = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const hours = parseVenueIntervals(slug, await res.json());
      if (!Object.keys(hours).length) throw new Error("no contracts parsed");
      table.venues[slug] = { source: url, fetched_at: new Date().toISOString(), ok: true, hours };
    } catch (e: any) {
      const old = prev?.venues[slug];
      table.venues[slug] = { source: url, fetched_at: old?.fetched_at ?? null, ok: false, error: String(e?.message ?? e), hours: old?.hours ?? {} };
    }
  }
  const json = JSON.stringify(table, null, 1);
  writeFileSync(latest, json + "\n");
  writeFileSync(join(dir, `${today}.json`), json + "\n");
  console.log(JSON.stringify({ generated_at: table.generated_at, mix: intervalMix(table), errors: Object.fromEntries(Object.entries(table.venues).filter(([, v]) => !v.ok).map(([s, v]) => [s, v.error])) }));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
