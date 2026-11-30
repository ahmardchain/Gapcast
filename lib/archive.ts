/**
 * Append-only hourly archive. Pure functions; the script layer does the file IO.
 *
 * Rules:
 * - A point is keyed by its UTC hour timestamp (ISO, ...:00:00.000Z).
 * - A timestamp already in the archive is NEVER overwritten. If a refetch returns a
 *   different value for it, that is counted as a conflict and the original is kept.
 * - Points are kept sorted by timestamp. Nothing is interpolated or deleted.
 */

/** [timestamp ISO, price, volume_24h | null, market_cap | null] */
export type ArchivePoint = [string, number, number | null, number | null];

export interface ArchiveSeries {
  schema: 1;
  kind: "wrapper" | "rwa";
  id: number;
  symbol: string;
  meta: Record<string, unknown>;
  source: string;
  points: ArchivePoint[];
  fetches: { at: string; added: number; conflicts: number; from: string | null; to: string | null }[];
}

export interface MergeResult {
  series: ArchiveSeries;
  added: number;
  unchanged: number;
  conflicts: number;
}

export function emptySeries(kind: ArchiveSeries["kind"], id: number, symbol: string, source: string, meta: Record<string, unknown> = {}): ArchiveSeries {
  return { schema: 1, kind, id, symbol, meta, source, points: [], fetches: [] };
}

/** Normalise any ISO-ish timestamp to the canonical ISO string; throws on garbage. */
export function canonicalTs(ts: string): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) throw new Error(`bad timestamp: ${ts}`);
  return d.toISOString();
}

function samePoint(a: ArchivePoint, b: ArchivePoint): boolean {
  const eq = (x: number | null, y: number | null) =>
    x === y || (x !== null && y !== null && Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(x)));
  return eq(a[1], b[1]) && eq(a[2], b[2]) && eq(a[3], b[3]);
}

export function isValidPoint(p: ArchivePoint): boolean {
  return typeof p[1] === "number" && Number.isFinite(p[1]) && p[1] > 0;
}

export function mergePoints(series: ArchiveSeries, incoming: ArchivePoint[], fetchedAt: string): MergeResult {
  const byTs = new Map<string, ArchivePoint>();
  for (const p of series.points) byTs.set(p[0], p);
  let added = 0;
  let unchanged = 0;
  let conflicts = 0;
  for (const raw of incoming) {
    if (!isValidPoint(raw)) continue;
    const p: ArchivePoint = [canonicalTs(raw[0]), raw[1], raw[2] ?? null, raw[3] ?? null];
    const existing = byTs.get(p[0]);
    if (!existing) {
      byTs.set(p[0], p);
      added++;
    } else if (samePoint(existing, p)) unchanged++;
    else conflicts++;
  }
  const points = [...byTs.values()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const tss = incoming.filter(isValidPoint).map((p) => canonicalTs(p[0])).sort();
  const next: ArchiveSeries = {
    ...series,
    points,
    fetches: [...series.fetches, { at: fetchedAt, added, conflicts, from: tss[0] ?? null, to: tss[tss.length - 1] ?? null }],
  };
  return { series: next, added, unchanged, conflicts };
}

export function lastTimestamp(series: ArchiveSeries): string | null {
  return series.points.length ? series.points[series.points.length - 1][0] : null;
}

/** Convert a /v3/cryptocurrency/quotes/historical quotes array into archive points (USD only). */
export function pointsFromV3Quotes(quotes: any[]): ArchivePoint[] {
  const out: ArchivePoint[] = [];
  for (const q of quotes ?? []) {
    const usd = q?.quote?.USD;
    if (!usd || typeof usd.price !== "number") continue;
    out.push([q.timestamp ?? usd.timestamp, usd.price, usd.volume_24h ?? null, usd.market_cap ?? null]);
  }
  return out;
}

/** Convert a /v5/real-world-assets/quotes/historical quotes array into archive points (USD only). */
export function pointsFromRwaQuotes(quotes: any[]): ArchivePoint[] {
  const out: ArchivePoint[] = [];
  for (const q of quotes ?? []) {
    if ((q?.convert_symbol ?? "USD") !== "USD") continue;
    if (typeof q?.average_tokenized_price !== "number") continue;
    out.push([q.timestamp, q.average_tokenized_price, q.tokenized_volume_24h ?? null, q.tokenized_market_cap ?? null]);
  }
  return out;
}

/** Hours missing between the first and last point (gaps the API skipped silently). */
export function missingHours(series: ArchiveSeries): string[] {
  if (series.points.length < 2) return [];
  const have = new Set(series.points.map((p) => p[0]));
  const out: string[] = [];
  const start = Date.parse(series.points[0][0]);
  const end = Date.parse(series.points[series.points.length - 1][0]);
  for (let t = start; t <= end; t += 3_600_000) {
    const iso = new Date(t).toISOString();
    if (!have.has(iso)) out.push(iso);
  }
  return out;
}

/** Split ids into request groups so that ids.length * periods stays <= maxPoints. */
export function planBatches<T>(ids: T[], periods: number, maxPoints = 10_000, maxIds = Infinity): T[][] {
  if (periods <= 0) throw new Error("periods must be > 0");
  if (periods > maxPoints) throw new Error(`a single id needs ${periods} points, over the ${maxPoints} limit; split the time range`);
  const per = Math.max(1, Math.min(maxIds, Math.floor(maxPoints / periods)));
  const out: T[][] = [];
  for (let i = 0; i < ids.length; i += per) out.push(ids.slice(i, i + per));
  return out;
}
