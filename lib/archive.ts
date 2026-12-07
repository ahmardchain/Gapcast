/**
 * Read the hourly archive (data/archive/derivatives/YYYY-MM-DD.jsonl.gz, concatenated gzip
 * members, one JSON object per line). Server-only.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import type { ExchangeRow, PairRow } from "./markets";

export const ARCHIVE_DIR = join(process.cwd(), "data", "archive", "derivatives");

export interface Receipt {
  endpoint: string;
  params: Record<string, string>;
  url: string;
  requested_at: string;
  http_status: number;
  error_code: number | null;
  error_message: string | null;
  credit_count: number | null;
  elapsed_ms: number;
  attempts: number;
}

export interface LiqRow {
  slug: string;
  symbol?: string;
  [k: string]: unknown;
}

export interface Snapshot {
  run: string;
  exchanges: ExchangeRow[];
  pairs: Record<string, PairRow[]>; // by coin symbol (per-coin calls for the original 20, all venues)
  coinSlugs: Record<string, string>; // symbol -> slug
  coinIds: Record<string, number>; // symbol -> CMC id
  /** every perp on each rankable venue, by CMC base id (per-venue calls, since 2026-12-07) */
  venuePairs: Record<number, PairRow[]>;
  liqCrypto: LiqRow[];
  receipts: { kind: string; coin?: string; ok: boolean; receipt: Receipt; sha256: string }[];
}

export function archiveFiles(dir = ARCHIVE_DIR): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /^\d{4}-\d{2}-\d{2}\.jsonl\.gz$/.test(f))
    .sort()
    .map((f) => join(dir, f));
}

export function readLines(file: string): any[] {
  return gunzipSync(readFileSync(file))
    .toString("utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}

const fileCache = new Map<string, { size: number; mtime: number; lines: any[] }>();

/** Lines of one file, cached by size+mtime; `slim` keeps only the pair fields the app reads. */
function cachedLines(file: string, slim: boolean): any[] {
  const st = statSync(file);
  const key = file + (slim ? "#slim" : "");
  const hit = fileCache.get(key);
  if (hit && hit.size === st.size && hit.mtime === st.mtimeMs) return hit.lines;
  let lines = readLines(file);
  if (slim)
    lines = lines.map((d) =>
      d.kind === "pairs" && d.ok
        ? { ...d, pairs: d.pairs.map((p: PairRow) => ({ ex: p.ex, pair: p.pair, quote: p.quote, funding_rate: p.funding_rate, oi_usd: p.oi_usd, vol_usd: p.vol_usd })) }
        : d.kind === "venue_pairs" && d.ok
          ? { ...d, pairs: d.pairs.map((p: PairRow) => ({ ex: p.ex, pair: p.pair, quote: p.quote, base: p.base, base_xsym: p.base_xsym, base_id: p.base_id, funding_rate: p.funding_rate, oi_usd: p.oi_usd, vol_usd: p.vol_usd })) }
          : d,
    );
  fileCache.set(key, { size: st.size, mtime: st.mtimeMs, lines });
  return lines;
}

/** All snapshots in the archive, oldest first. */
export function loadSnapshots(dir = ARCHIVE_DIR, opts: { slim?: boolean } = {}): Snapshot[] {
  const byRun = new Map<string, Snapshot>();
  for (const f of archiveFiles(dir)) {
    for (const d of cachedLines(f, !!opts.slim)) {
      let s = byRun.get(d.run);
      if (!s) byRun.set(d.run, (s = { run: d.run, exchanges: [], pairs: {}, coinSlugs: {}, coinIds: {}, venuePairs: {}, liqCrypto: [], receipts: [] }));
      s.receipts.push({ kind: d.kind, coin: d.coin?.symbol ?? d.venue?.slug, ok: d.ok, receipt: d.receipt, sha256: d.response_sha256 });
      if (!d.ok) continue;
      if (d.kind === "exchanges") s.exchanges = d.exchanges;
      else if (d.kind === "pairs") {
        s.pairs[d.coin.symbol] = d.pairs;
        s.coinSlugs[d.coin.symbol] = d.coin.slug;
        s.coinIds[d.coin.symbol] = d.coin.id;
      } else if (d.kind === "venue_pairs") {
        for (const p of d.pairs as PairRow[]) if (p.base_id != null) (s.venuePairs[p.base_id] ??= []).push(p);
      } else if (d.kind === "liq_crypto") s.liqCrypto = d.rows;
    }
  }
  return [...byRun.values()].sort((a, b) => a.run.localeCompare(b.run));
}

/**
 * All perp rows for one coin in one snapshot. The per-coin call (original 20) covers every
 * venue; the per-venue calls cover every coin on the rankable venues and carry the venue's
 * own symbol, so they win for those venues.
 */
export function marketsFor(s: Snapshot, coin: { id: number; symbol: string }): PairRow[] {
  const venueRows = s.venuePairs[coin.id] ?? [];
  const covered = new Set(venueRows.map((p) => p.ex));
  const perCoin = s.coinIds[coin.symbol] === coin.id ? (s.pairs[coin.symbol] ?? []) : [];
  return [...perCoin.filter((p) => !covered.has(p.ex)), ...venueRows];
}

/** The venue's own base symbol for a row (stored since 2026-12-07; older rows: from the pair string). */
export function exchangeSymbolOf(p: PairRow): string | null {
  return p.base_xsym ?? (p.pair ? p.pair.split("/")[0] : null);
}

/** Stablecoin preference for picking one market per venue: USDT, then USDC, then USD, then the rest. */
export const quotePref = (q: string) => (q === "USDT" ? 0 : q === "USDC" ? 1 : q === "USD" ? 2 : 3);

/** Each venue's best market for a coin in one snapshot (preferred quote, then highest OI). */
export function bestPerVenue(rows: PairRow[]): Map<string, PairRow> {
  const best = new Map<string, PairRow>();
  for (const p of rows) {
    const cur = best.get(p.ex);
    if (!cur || quotePref(p.quote) < quotePref(cur.quote) || (quotePref(p.quote) === quotePref(cur.quote) && (p.oi_usd ?? 0) > (cur.oi_usd ?? 0))) best.set(p.ex, p);
  }
  return best;
}

/** Funding-rate series per venue for one coin: venue slug -> [{t, rate}] (best stablecoin pair). */
export function fundingSeries(snaps: Snapshot[], coin: { id: number; symbol: string }): Record<string, { t: string; rate: number }[]> {
  const out: Record<string, { t: string; rate: number }[]> = {};
  for (const s of snaps) for (const [ex, p] of bestPerVenue(marketsFor(s, coin))) if (p.funding_rate != null) (out[ex] ??= []).push({ t: s.run, rate: p.funding_rate });
  return out;
}
