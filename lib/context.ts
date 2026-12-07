/**
 * Parsers for the context calls on the calculator page (pure, tested in tests/context.test.ts):
 *   /v1/exchange/info                          venue logo + the venue's own fee-schedule page
 *   /v2/cryptocurrency/quotes/latest           the coin's spot price and 24h change
 *   /v2/cryptocurrency/info                    the coin's logo
 *   /v5/derivatives/liquidations/quotes/latest market-wide long/short liquidations
 */

export interface VenueInfo {
  logo: string | null;
  feeUrl: string | null;
}

/** /v1/exchange/info?slug=a,b,c → { slug: {logo, feeUrl} }. CMC keys the data by slug when queried by slug. */
export function parseExchangeInfo(data: unknown): Record<string, VenueInfo> {
  const out: Record<string, VenueInfo> = {};
  if (!data || typeof data !== "object") return out;
  for (const [key, v] of Object.entries(data as Record<string, any>)) {
    if (!v || typeof v !== "object") continue;
    const slug = typeof v.slug === "string" ? v.slug : key;
    const fee = Array.isArray(v.urls?.fee) ? v.urls.fee.find((u: unknown) => typeof u === "string" && /^https:\/\//.test(u)) : null;
    out[slug] = { logo: typeof v.logo === "string" ? v.logo : null, feeUrl: fee ?? null };
  }
  return out;
}

export interface SpotQuote {
  price: number;
  change24hPct: number | null;
  lastUpdated: string | null;
}

/** /v2/cryptocurrency/quotes/latest?id=N → USD quote, or null. */
export function parseQuote(data: unknown, id: number): SpotQuote | null {
  const row = (data as any)?.[String(id)];
  const usd = (Array.isArray(row) ? row[0] : row)?.quote?.USD;
  if (!usd || typeof usd.price !== "number" || !Number.isFinite(usd.price)) return null;
  return { price: usd.price, change24hPct: typeof usd.percent_change_24h === "number" ? usd.percent_change_24h : null, lastUpdated: usd.last_updated ?? null };
}

/** /v2/cryptocurrency/info?id=N → logo URL, or null. */
export function parseCoinLogo(data: unknown, id: number): string | null {
  const row = (data as any)?.[String(id)];
  const logo = (Array.isArray(row) ? row[0] : row)?.logo;
  return typeof logo === "string" && /^https:\/\//.test(logo) ? logo : null;
}

export interface MarketLiq {
  long1h: number;
  short1h: number;
  long24h: number;
  short24h: number;
}

/** /v5/derivatives/liquidations/quotes/latest → market-wide USD liquidations, or null. */
export function parseMarketLiq(data: unknown): MarketLiq | null {
  const q = (data as any)?.quotes?.find?.((x: any) => x?.symbol === "USD") ?? (data as any)?.quotes?.[0];
  if (!q) return null;
  const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : 0);
  const r = { long1h: n(q.long_liquidations_1h), short1h: n(q.short_liquidations_1h), long24h: n(q.long_liquidations_24h), short24h: n(q.short_liquidations_24h) };
  return r.long24h + r.short24h + r.long1h + r.short1h > 0 ? r : null;
}

/** Share of liquidations that hit longs, or null when there were none. */
export function longShare(long: number, short: number): number | null {
  const t = long + short;
  return t > 0 ? long / t : null;
}
