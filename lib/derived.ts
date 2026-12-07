/**
 * Read the files scripts/build-derived.ts writes (data/derived/). Server-only, cached per
 * process. Missing files are reported as missing, never replaced with defaults.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export const DERIVED_DIR = join(process.cwd(), "data", "derived");

export interface CatalogCoin {
  id: number;
  symbol: string;
  first_seen: string;
  venues: number;
  oi_usd: number;
  archived_all_venues: boolean;
}
export interface Catalog {
  built_at: string;
  latest_run: string | null;
  coins: CatalogCoin[];
}
export interface CoinSeries {
  id: number;
  symbol: string;
  first_seen: string;
  window_hours: number;
  venues: Record<string, { quote: string; xsym: string | null; points: [string, number][] }>;
}
export interface ArchiveStats {
  built_at: string;
  snapshots: number;
  first_run: string | null;
  latest_run: string | null;
  calls: number;
  credits: number;
  failed: { run: string; endpoint: string; params: Record<string, string>; http: number; message: string | null }[];
  latest_credits: number;
  latest_receipts: { kind: string; key: string | null; ok: boolean; endpoint: string; params: Record<string, string>; http: number; credits: number | null; sha256: string }[];
  coins: number;
  markets_latest: number;
}

const cache = new Map<string, { mtime: number; v: unknown }>();
function readJson<T>(rel: string): T | null {
  const f = join(DERIVED_DIR, rel);
  if (!existsSync(f)) return null;
  const mtime = statSync(f).mtimeMs;
  const hit = cache.get(f);
  if (hit && hit.mtime === mtime) return hit.v as T;
  const v = JSON.parse(readFileSync(f, "utf8")) as T;
  cache.set(f, { mtime, v });
  return v;
}

export const catalog = () => readJson<Catalog>("catalog.json");
export const archiveStats = () => readJson<ArchiveStats>("archive-stats.json");
export const seriesFor = (id: number) => (Number.isInteger(id) ? readJson<CoinSeries>(`series/${id}.json`) : null);
export const perpIds = () => new Set((catalog()?.coins ?? []).map((c) => c.id));
