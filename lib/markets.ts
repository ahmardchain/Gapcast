/**
 * Turn CMC rows (live or archived) into VenueMarket inputs for the cost engine.
 * Archived row shapes are written by scripts/archive-derivatives.ts.
 */
import type { VenueMarket } from "./cost";

export interface ExchangeRow {
  id: number;
  slug: string;
  name: string;
  maker_fees: number | null;
  taker_fees: number | null;
  oi_usd: number | null;
  liquidity_score: number | null;
}

export interface PairRow {
  ex: string;
  ex_id: number;
  pair: string;
  quote: string;
  funding_rate: number | null;
  oi_usd: number | null;
  vol_usd: number | null;
  exclusions: string[] | null;
  outlier: boolean | null;
  last_updated: string | null;
  price?: number | null;
  /** CMC base symbol and the venue's own base symbol (archived since per-venue recording began) */
  base?: string;
  base_xsym?: string | null;
  base_id?: number;
  index_basis?: number | null;
}

/** Map a raw CMC /v5/exchange/derivatives/list exchange into ExchangeRow. */
export function exchangeRowFromCmc(e: any): ExchangeRow {
  const q = e.quotes?.[0] ?? {};
  return {
    id: e.exchange_id ?? e.id,
    slug: e.exchange_slug ?? e.slug,
    name: e.exchange_name ?? e.name,
    maker_fees: q.maker_fees ?? null,
    taker_fees: q.taker_fees ?? null,
    oi_usd: q.open_interest_usd ?? null,
    liquidity_score: e.liquidity_score ?? null,
  };
}

/** Map a raw CMC market pair (crypto derivatives market-pairs) into PairRow, or null if it isn't a perp on `cryptoId`. */
export function pairRowFromCmc(p: any, cryptoId?: number): PairRow | null {
  if (cryptoId != null && p.market_pair_base?.crypto_id !== cryptoId) return null;
  const er = p.exchange_reported_quotes?.[0] ?? {};
  const q = p.quotes?.[0] ?? {};
  return {
    ex: p.exchange?.exchange_slug ?? p.exchange?.slug,
    ex_id: p.exchange?.exchange_id ?? p.exchange?.id,
    pair: p.market_pair_symbol ?? p.market_pair,
    quote: p.market_pair_quote?.symbol ?? p.market_pair_quote?.exchange_symbol,
    funding_rate: er.funding_rate ?? null,
    oi_usd: q.open_interest ?? null,
    vol_usd: q.volume_24h ?? null,
    exclusions: p.exclusions ?? [],
    outlier: !!p.outlier_detected,
    last_updated: er.last_updated ?? q.last_updated ?? null,
    price: q.price ?? null,
    base: p.market_pair_base?.symbol,
    base_xsym: p.market_pair_base?.exchange_symbol ?? null,
    base_id: p.market_pair_base?.crypto_id,
    index_basis: er.index_basis ?? null,
  };
}

export function toVenueMarkets(pairs: PairRow[], exchanges: ExchangeRow[]): VenueMarket[] {
  const ex = new Map(exchanges.map((e) => [e.slug, e]));
  return pairs
    .filter((p) => p.ex)
    .map((p) => {
      const e = ex.get(p.ex);
      return {
        exchangeSlug: p.ex,
        exchangeName: e?.name ?? p.ex,
        pair: p.pair,
        quote: p.quote,
        fundingRate: p.funding_rate,
        oiUsd: p.oi_usd,
        volUsd: p.vol_usd,
        lastUpdated: p.last_updated,
        makerPct: e?.maker_fees ?? null,
        takerPct: e?.taker_fees ?? null,
        liquidityScore: e?.liquidity_score ?? null,
        excludedByCmc: p.exclusions ?? [],
        outlier: !!p.outlier,
        base: p.base,
        baseExchangeSymbol: p.base_xsym ?? null,
      };
    });
}
