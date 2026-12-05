/**
 * Read the hourly archive (data/archive/derivatives/YYYY-MM-DD.jsonl.gz, concatenated gzip
 * members, one JSON object per line). Server-only.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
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
  pairs: Record<string, PairRow[]>; // by coin symbol
  coinSlugs: Record<string, string>; // symbol -> slug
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

/** All snapshots in the archive, oldest first. */
export function loadSnapshots(dir = ARCHIVE_DIR): Snapshot[] {
  const byRun = new Map<string, Snapshot>();
  for (const f of archiveFiles(dir)) {
    for (const d of readLines(f)) {
      let s = byRun.get(d.run);
      if (!s) byRun.set(d.run, (s = { run: d.run, exchanges: [], pairs: {}, coinSlugs: {}, liqCrypto: [], receipts: [] }));
      s.receipts.push({ kind: d.kind, coin: d.coin?.symbol, ok: d.ok, receipt: d.receipt, sha256: d.response_sha256 });
      if (!d.ok) continue;
      if (d.kind === "exchanges") s.exchanges = d.exchanges;
      else if (d.kind === "pairs") {
        s.pairs[d.coin.symbol] = d.pairs;
        s.coinSlugs[d.coin.symbol] = d.coin.slug;
      } else if (d.kind === "liq_crypto") s.liqCrypto = d.rows;
    }
  }
  return [...byRun.values()].sort((a, b) => a.run.localeCompare(b.run));
}

/** Funding-rate series per venue for one coin: venue slug -> [{t, rate}] (best stablecoin pair). */
export function fundingSeries(snaps: Snapshot[], coin: string): Record<string, { t: string; rate: number }[]> {
  const pref = (q: string) => (q === "USDT" ? 0 : q === "USDC" ? 1 : q === "USD" ? 2 : 3);
  const out: Record<string, { t: string; rate: number }[]> = {};
  for (const s of snaps) {
    const best = new Map<string, PairRow>();
    for (const p of s.pairs[coin] ?? []) {
      const cur = best.get(p.ex);
      if (!cur || pref(p.quote) < pref(cur.quote) || (pref(p.quote) === pref(cur.quote) && (p.oi_usd ?? 0) > (cur.oi_usd ?? 0))) best.set(p.ex, p);
    }
    for (const [ex, p] of best) if (p.funding_rate != null) (out[ex] ??= []).push({ t: s.run, rate: p.funding_rate });
  }
  return out;
}
