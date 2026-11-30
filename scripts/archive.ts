/**
 * Hourly archive job. Safe to run any number of times (append-only, idempotent).
 *
 *   npm run archive
 *
 * 1. Universe: top tokenized stocks/ETFs by 24h tokenized volume (assets/list), frozen in
 *    data/universe.json once created (new members can be added, none removed).
 * 2. Snapshot: /v5/real-world-assets/quotes/latest for the universe, appended to
 *    data/archive/latest/YYYY-MM.jsonl (our own aggregate series, every run).
 * 3. Wrapper history: /v3/cryptocurrency/quotes/historical hourly for every wrapper token,
 *    from the last archived hour (or the plan window start) to now.
 * 4. RWA history: /v5/real-world-assets/quotes/historical hourly. Currently 403/1006 on our
 *    plan; the job tries one cheap call each run and archives automatically once it works.
 *
 * Every call's receipt is appended to data/receipts/YYYY-MM-DD.jsonl.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createClient, type CmcResult } from "../lib/cmc";
import { emptySeries, lastTimestamp, mergePoints, planBatches, pointsFromRwaQuotes, pointsFromV3Quotes, type ArchiveSeries } from "../lib/archive";

const ROOT = process.cwd();
const DATA = join(ROOT, "data");
const UNIVERSE_FILE = join(DATA, "universe.json");
const UNIVERSE_SIZE = 50;
const PLAN_HOURLY_DAYS = 30; // Startup/current plan: 1 month of hourly history
const SAFETY_HOURS = 6; // stay inside the plan window
const MAX_IDS_PER_CALL = 10;

const client = createClient();
const now = new Date();
const runAt = now.toISOString();
let creditsUsed = 0;

function writeJson(path: string, v: unknown) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(v) + "\n");
}
function readJson<T>(path: string): T | null {
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as T) : null;
}
function logReceipt(r: CmcResult) {
  creditsUsed += r.receipt.credit_count ?? 0;
  const f = join(DATA, "receipts", `${runAt.slice(0, 10)}.jsonl`);
  mkdirSync(dirname(f), { recursive: true });
  appendFileSync(f, JSON.stringify({ run: runAt, ...r.receipt }) + "\n");
}
async function get(endpoint: string, params: Record<string, string | number>) {
  const r = await client.get(endpoint, params);
  logReceipt(r);
  return r;
}

interface UniverseAsset {
  rwa_id: number;
  symbol: string;
  name: string;
  asset_type: string;
  added_at: string;
  wrappers: { crypto_id: number; symbol: string; issuer_id: string; issuer_name: string }[];
}
interface Universe { created_at: string; updated_at: string; rule: string; assets: UniverseAsset[] }

async function refreshUniverse(): Promise<Universe> {
  const existing = readJson<Universe>(UNIVERSE_FILE);
  let assets = existing?.assets ?? [];
  if (!existing) {
    const lists = await Promise.all(["stock", "etf"].map((t) => get("/v5/real-world-assets/assets/list", { asset_type: t, sort: "tokenized_volume_24h", limit: 250 })));
    const all = lists.flatMap((r) => (r.ok ? r.data?.rwa_assets ?? [] : []));
    if (!all.length) throw new Error("assets/list returned nothing; not creating a universe");
    const top = all
      .filter((a: any) => a.has_tokens && Number(a.tokenized_volume_24h) > 0)
      .sort((a: any, b: any) => Number(b.tokenized_volume_24h) - Number(a.tokenized_volume_24h))
      .slice(0, UNIVERSE_SIZE);
    assets = top.map((a: any) => ({ rwa_id: a.rwa_id, symbol: a.symbol, name: a.name, asset_type: a.asset_type, added_at: runAt, wrappers: [] }));
  }
  // quotes/latest: wrappers per asset + the snapshot
  const latest = await get("/v5/real-world-assets/quotes/latest", { rwa_id: assets.map((a) => a.rwa_id).join(",") });
  if (latest.ok) {
    const rows = latest.data?.rwa_assets ?? [];
    for (const row of rows) {
      const a = assets.find((x) => x.rwa_id === row.rwa_id);
      if (!a) continue;
      for (const t of row.tokens ?? []) {
        if (!t.crypto_id || a.wrappers.some((w) => w.crypto_id === t.crypto_id)) continue;
        a.wrappers.push({ crypto_id: t.crypto_id, symbol: t.symbol, issuer_id: t.issuer_id, issuer_name: t.issuer_name });
      }
    }
    const snapFile = join(DATA, "archive", "latest", `${runAt.slice(0, 7)}.jsonl`);
    mkdirSync(dirname(snapFile), { recursive: true });
    appendFileSync(
      snapFile,
      JSON.stringify({
        run: runAt,
        assets: rows.map((r: any) => ({
          rwa_id: r.rwa_id,
          symbol: r.symbol,
          last_updated: r.last_updated,
          average_tokenized_price: r.average_tokenized_price,
          tokenized_volume_24h: r.tokenized_volume_24h,
          tokenized_market_cap: r.tokenized_market_cap,
          tokens: (r.tokens ?? []).map((t: any) => ({ crypto_id: t.crypto_id, price: t.price, volume_24h: t.volume_24h })),
        })),
      }) + "\n",
    );
  } else console.warn(`quotes/latest failed: ${latest.receipt.http_status} ${latest.receipt.error_code} ${latest.receipt.error_message}`);
  const u: Universe = {
    created_at: existing?.created_at ?? runAt,
    updated_at: runAt,
    rule: `top ${UNIVERSE_SIZE} stocks+ETFs with has_tokens by 24h tokenized volume at creation; members are never removed`,
    assets,
  };
  writeJson(UNIVERSE_FILE, u);
  return u;
}

function windowStart(last: string | null): Date {
  const planStart = new Date(now.getTime() - PLAN_HOURLY_DAYS * 86_400_000 + SAFETY_HOURS * 3_600_000);
  if (!last) return planStart;
  const next = new Date(Date.parse(last) + 3_600_000);
  return next > planStart ? next : planStart;
}

async function archiveSeries(
  kind: "wrapper" | "rwa",
  items: { id: number; symbol: string; meta: Record<string, unknown> }[],
  endpoint: string,
  idParam: "id" | "rwa_id",
  extract: (data: any, id: number) => any[],
  toPoints: (q: any[]) => any[],
) {
  const dir = join(DATA, "archive", kind === "wrapper" ? "wrappers" : "rwa");
  // group items by start hour so each request has one window
  const groups = new Map<string, typeof items>();
  const loaded = new Map<number, ArchiveSeries>();
  for (const it of items) {
    const s = readJson<ArchiveSeries>(join(dir, `${it.id}.json`)) ?? emptySeries(kind, it.id, it.symbol, endpoint, it.meta);
    loaded.set(it.id, s);
    const start = windowStart(lastTimestamp(s)).toISOString().slice(0, 13) + ":00:00.000Z";
    if (Date.parse(start) > now.getTime() - 3_600_000) continue; // up to date
    groups.set(start, [...(groups.get(start) ?? []), it]);
  }
  let added = 0, conflicts = 0, calls = 0, failed = 0;
  for (const [start, its] of groups) {
    const periods = Math.ceil((now.getTime() - Date.parse(start)) / 3_600_000) + 1;
    for (const batch of planBatches(its, periods, 10_000, MAX_IDS_PER_CALL)) {
      calls++;
      const r = await get(endpoint, { [idParam]: batch.map((b) => b.id).join(","), interval: "hourly", time_start: start, time_end: now.toISOString() });
      if (!r.ok) {
        failed++;
        console.warn(`${kind} ${batch.map((b) => b.symbol).join(",")}: HTTP ${r.receipt.http_status} ${r.receipt.error_code} ${r.receipt.error_message}`);
        continue;
      }
      for (const it of batch) {
        const s = loaded.get(it.id)!;
        const m = mergePoints({ ...s, meta: { ...s.meta, ...it.meta } }, toPoints(extract(r.data, it.id)), runAt);
        added += m.added;
        conflicts += m.conflicts;
        loaded.set(it.id, m.series);
        writeJson(join(dir, `${it.id}.json`), m.series);
      }
    }
  }
  console.log(`${kind}: ${items.length} series, ${calls} calls (${failed} failed), +${added} points, ${conflicts} conflicts kept-original`);
  return { added, failed, calls };
}

async function main() {
  console.log(`archive run ${runAt}`);
  const u = await refreshUniverse();
  const wrappers = u.assets.flatMap((a) => a.wrappers.map((w) => ({ id: w.crypto_id, symbol: w.symbol, meta: { rwa_id: a.rwa_id, rwa_symbol: a.symbol, issuer_id: w.issuer_id, issuer_name: w.issuer_name } })));
  console.log(`universe: ${u.assets.length} assets, ${wrappers.length} wrappers`);

  // RWA aggregate history: one cheap access check, then the full archive if it works
  const check = await get("/v5/real-world-assets/quotes/historical", { rwa_id: u.assets[0].rwa_id, interval: "hourly", count: 1 });
  if (check.ok) {
    await archiveSeries(
      "rwa",
      u.assets.map((a) => ({ id: a.rwa_id, symbol: a.symbol, meta: { name: a.name, asset_type: a.asset_type } })),
      "/v5/real-world-assets/quotes/historical",
      "rwa_id",
      (data, id) => (data?.rwa_assets ?? []).find((x: any) => x.rwa_id === id)?.quotes ?? [],
      pointsFromRwaQuotes,
    );
  } else {
    console.log(`rwa quotes/historical not available yet: HTTP ${check.receipt.http_status} / ${check.receipt.error_code}`);
  }

  await archiveSeries(
    "wrapper",
    wrappers,
    "/v3/cryptocurrency/quotes/historical",
    "id",
    (data, id) => data?.[String(id)]?.quotes ?? [],
    pointsFromV3Quotes,
  );

  const status = { last_run: runAt, credits_used: creditsUsed, rwa_history_available: check.ok, universe: u.assets.length, wrappers: wrappers.length };
  writeJson(join(DATA, "archive", "status.json"), status);
  console.log(status);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
