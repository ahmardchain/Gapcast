/**
 * Every perp on one venue: /v5/exchange/derivatives/market-pairs/list/latest
 * (exchange_slug, category=perpetual). Measured 2026-12-07: limit=1000 returns a venue's whole
 * perp list (Binance 838 pairs, 4 credits), limit=5000 is rejected ("Limit cannot exceed 5000"),
 * and `start` pages past the end return an empty list (1 credit). We page until a short page.
 */
import type { PairRow } from "./markets";

export const VENUE_PAIRS_ENDPOINT = "/v5/exchange/derivatives/market-pairs/list/latest";
export const PAGE_LIMIT = 1000;
export const MAX_PAGES = 10;

/** Map one market pair from the per-venue endpoint (exchange given separately) into a PairRow. */
export function venuePairRowFromCmc(p: any, exchange: { slug: string; id: number }): PairRow | null {
  if (!p || (p.category && p.category !== "perpetual")) return null;
  const er = p.exchange_reported_quotes?.[0] ?? {};
  const q = p.quotes?.[0] ?? {};
  const base = p.market_pair_base ?? {};
  if (!base.symbol && !base.exchange_symbol) return null;
  return {
    ex: exchange.slug,
    ex_id: exchange.id,
    pair: p.market_pair_symbol ?? `${base.symbol}/${p.market_pair_quote?.symbol}`,
    quote: p.market_pair_quote?.symbol ?? p.market_pair_quote?.exchange_symbol,
    base: base.symbol ?? base.exchange_symbol,
    base_xsym: base.exchange_symbol ?? null,
    base_id: base.crypto_id,
    funding_rate: typeof er.funding_rate === "number" && Number.isFinite(er.funding_rate) ? er.funding_rate : null,
    index_basis: er.index_basis ?? null,
    oi_usd: q.open_interest ?? er.open_interest ?? null,
    vol_usd: q.volume_24h ?? null,
    price: q.price ?? null,
    exclusions: p.exclusions ?? [],
    outlier: !!p.outlier_detected,
    last_updated: er.last_updated ?? q.last_updated ?? null,
  };
}

/**
 * Fetch pages (start = 1, 1+limit, ...) until a page comes back shorter than `limit`, a page
 * fails, or maxPages is reached. Returns every page result so each keeps its own receipt.
 */
export async function fetchAllPages<R extends { ok: boolean }>(
  getPage: (start: number, limit: number) => Promise<R>,
  countOf: (r: R) => number,
  limit = PAGE_LIMIT,
  maxPages = MAX_PAGES,
): Promise<{ pages: R[]; complete: boolean }> {
  const pages: R[] = [];
  for (let i = 0; i < maxPages; i++) {
    const r = await getPage(1 + i * limit, limit);
    pages.push(r);
    if (!r.ok) return { pages, complete: false };
    if (countOf(r) < limit) return { pages, complete: true };
  }
  return { pages, complete: false };
}
