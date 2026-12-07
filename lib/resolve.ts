/**
 * Resolve what someone typed ("wif", "dogwifhat", "TON", "ena") to one CMC coin.
 * Candidates come from /v1/cryptocurrency/map (0 credits). Many symbols are shared (WIF
 * matches 7 coins), so within a match tier we prefer a coin that has perps on the venues we
 * archive, then CMC rank.
 */
export interface MapRow {
  id: number;
  name: string;
  symbol: string;
  slug: string;
  rank: number | null;
  is_active?: number;
}

/** Names people use that differ from CMC's current symbol -> CMC id (Toncoin is listed as GRAM, slug "gram"). */
export const ALIASES: Record<string, number> = { TON: 11419, TONCOIN: 11419 };

export function normalizeQuery(q: string | null | undefined): string {
  const t = String(q ?? "").trim().replace(/^\$/, "");
  // "WIF/USDT", "ENA-PERP", "SOLUSDT"; a bare "USDC" or "BUSD" stays as typed
  const stripped = t.replace(/(?:[/\-_ ](?:USDT|USDC|USD|PERP)|(?<=[A-Za-z0-9]{2})(?:USDT|USDC))$/i, "").trim();
  return stripped || t;
}

export function resolveCoin(query: string | null | undefined, rows: MapRow[], perpIds: Set<number>): MapRow | null {
  const q = normalizeQuery(query);
  if (!q) return null;
  const up = q.toUpperCase();
  const low = q.toLowerCase();
  const better = (a: MapRow, b: MapRow) => {
    const pa = perpIds.has(a.id) ? 0 : 1, pb = perpIds.has(b.id) ? 0 : 1;
    if (pa !== pb) return pa - pb;
    return (a.rank ?? Infinity) - (b.rank ?? Infinity);
  };
  const tiers: ((r: MapRow) => boolean)[] = [
    (r) => ALIASES[up] != null && r.id === ALIASES[up],
    (r) => r.slug === low,
    (r) => r.symbol.toUpperCase() === up,
    (r) => r.name.toLowerCase() === low,
    (r) => low.length >= 3 && r.name.toLowerCase().startsWith(low),
  ];
  for (const t of tiers) {
    const hits = rows.filter((r) => r.is_active !== 0 && t(r)).sort(better);
    if (hits.length) return hits[0];
  }
  return null;
}
