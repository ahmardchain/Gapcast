/**
 * Server-only CMC access for the web app: a 60-second in-memory cache in front of the CMC
 * client. Every real call is also recorded, with the raw response, in the shared raw store
 * (lib/rawStore.ts) so /receipts and /api/raw/:id work on every serverless instance.
 * The API key is read from CMC_API_KEY on the server and never sent to the browser.
 */
import "server-only";
import { createHash } from "node:crypto";
import { createClient, curlFor, type CmcResult, type Params, type Receipt } from "./cmc";
import { catalog, perpIds } from "./derived";
import { ALIASES, normalizeQuery, resolveCoin, type MapRow } from "./resolve";
import { onePerExchange, type VenueMarket } from "./cost";
import { parseCoinLogo, parseExchangeInfo, parseMarketLiq, parseQuote, type MarketLiq, type SpotQuote, type VenueInfo } from "./context";
import { withNames, type ListedCoin } from "./coinList";
import { exchangeRowFromCmc, pairRowFromCmc, toVenueMarkets } from "./markets";
import { getRawStore } from "./rawStore";

export const TTL_MS = 60_000;

export interface Call {
  id: string; // stable for (endpoint, params, requested_at)
  receipt: Receipt;
  sha256: string;
  cached: boolean;
  cmcTimestamp: string | null;
  curl: string;
}

type State = { cache: Map<string, { at: number; r: CmcResult; call: Call }> };
const g = globalThis as unknown as { __gapcast?: State };
const state: State = (g.__gapcast ??= { cache: new Map() });
const client = createClient();

export function sha256(body: unknown) {
  return createHash("sha256").update(JSON.stringify(body)).digest("hex");
}

export const ALLOWED = new Set([
  "/v5/cryptocurrency/derivatives/market-pairs/list/latest",
  "/v5/exchange/derivatives/list",
  "/v5/derivatives/liquidations/cryptocurrency/list/latest",
  "/v1/key/info",
  "/v1/cryptocurrency/map",
  "/v1/exchange/info",
  "/v2/cryptocurrency/quotes/latest",
  "/v2/cryptocurrency/info",
  "/v5/derivatives/liquidations/quotes/latest",
]);

export const DAY_MS = 24 * 3_600_000;

/** A coin as the calculator needs it. */
export interface Coin {
  id: number;
  slug: string;
  symbol: string; // CMC symbol
  name: string;
  label: string; // what we show (TON for CMC's GRAM)
}

export interface Resolution {
  coin: Coin | null;
  query: string;
  calls: Call[];
  error: string | null;
}

const LABELS: Record<number, string> = { 11419: "TON" };

const coinListCache = globalThis as unknown as { __gapcastCoins?: { at: number; ttl: number; coins: ListedCoin[] } };
const NAME_MISS_MS = 10 * 60_000;

/**
 * Every archived perp coin, named from /v1/cryptocurrency/map when that call works.
 * The map is cached for a day; a failed map still returns the catalog (symbol as name)
 * and is retried after a short wait so a missing key does not refetch on every page.
 */
export async function supportedCoinList(): Promise<ListedCoin[]> {
  const base = catalog()?.coins ?? [];
  const hit = coinListCache.__gapcastCoins;
  if (hit && Date.now() - hit.at < hit.ttl && hit.coins.length === base.length) return hit.coins;
  const names = new Map<number, string>();
  try {
    for (const start of [1, 5001, 10001]) {
      const page = await cmcGet("/v1/cryptocurrency/map", { listing_status: "active", start, limit: 5000 }, DAY_MS);
      if (!page.r.ok) break;
      for (const row of page.r.data ?? []) {
        if (row && typeof row.id === "number" && typeof row.name === "string" && row.name.trim()) names.set(row.id, row.name.trim());
      }
      if ((page.r.data ?? []).length < 5000) break;
    }
  } catch {
    // The catalog list is still usable without names.
  }
  const coins = withNames(base, names);
  coinListCache.__gapcastCoins = { at: Date.now(), ttl: names.size > 0 ? DAY_MS : NAME_MISS_MS, coins };
  return coins;
}

/**
 * Resolve a typed coin with /v1/cryptocurrency/map (0 credits, cached 24h): first by symbol,
 * then against the full active list for names and slugs.
 */
export async function resolveLive(q: string): Promise<Resolution> {
  const query = normalizeQuery(q);
  const calls: Call[] = [];
  if (!query) return { coin: null, query, calls, error: null };
  const ids = perpIds();
  const toCoin = (r: MapRow): Coin => ({ id: r.id, slug: r.slug, symbol: r.symbol, name: r.name, label: LABELS[r.id] ?? r.symbol });

  // Fast path: a ticker we already know has perps. Anything else goes to the full list, which
  // also matches tickers, so CMC never sees a name like "ethena" sent as a symbol (it answers 400).
  const known = new Set((catalog()?.coins ?? []).map((c) => c.symbol.toUpperCase()));
  if (/^[A-Za-z0-9.$]{1,15}$/.test(query) && !ALIASES[query.toUpperCase()] && known.has(query.toUpperCase())) {
    const bySym = await cmcGet("/v1/cryptocurrency/map", { symbol: query.toUpperCase() }, DAY_MS);
    calls.push(bySym.call);
    const hit = bySym.r.ok ? resolveCoin(query, bySym.r.data ?? [], ids) : null;
    if (hit) return { coin: toCoin(hit), query, calls, error: null };
  }
  const rows: MapRow[] = [];
  for (const start of [1, 5001, 10001]) {
    const page = await cmcGet("/v1/cryptocurrency/map", { listing_status: "active", start, limit: 5000 }, DAY_MS);
    calls.push(page.call);
    if (!page.r.ok) return { coin: null, query, calls, error: `CoinMarketCap coin list request failed: HTTP ${page.call.receipt.http_status} ${page.call.receipt.error_message ?? ""}`.trim() };
    rows.push(...(page.r.data ?? []));
    if ((page.r.data ?? []).length < 5000) break;
  }
  const hit = resolveCoin(query, rows, ids);
  return { coin: hit ? toCoin(hit) : null, query, calls, error: null };
}

export async function cmcGet(endpoint: string, params: Params, ttl = TTL_MS): Promise<{ r: CmcResult; call: Call }> {
  if (!ALLOWED.has(endpoint)) throw new Error(`endpoint not allowed: ${endpoint}`);
  const key = endpoint + "?" + new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();
  const hit = state.cache.get(key);
  if (hit && Date.now() - hit.at < ttl && hit.r.ok) {
    // The response cache can outlive a raw-store write (another bundle, a failed write).
    await getRawStore().ensureCall(hit.call, hit.r.body);
    return { r: hit.r, call: { ...hit.call, cached: true } };
  }
  const r = await client.get(endpoint, params);
  const call: Call = {
    id: createHash("sha1").update(key + r.receipt.requested_at).digest("hex").slice(0, 10),
    receipt: r.receipt,
    sha256: sha256(r.body),
    cached: false,
    cmcTimestamp: r.body?.status?.timestamp ?? null,
    curl: curlFor(r.receipt),
  };
  state.cache.set(key, { at: Date.now(), r, call });
  // By id, not by request key: a later call to the same endpoint must not erase this body.
  await getRawStore().publishCall(call, r.body);
  return { r, call };
}

/** Exact CMC body for a receipt id, including one stored by another instance. */
export async function rawById(id: string): Promise<{ call: Call; body: unknown } | null> {
  return getRawStore().loadRaw(id);
}

/** Recent calls from every instance, newest first (capped in the store). */
export async function callLog(): Promise<Call[]> {
  return getRawStore().loadCalls();
}

export interface LiveInputs {
  markets: VenueMarket[];
  allPairs: number;
  liq: { long1h: number; short1h: number; long4h: number; short4h: number; long24h: number; short24h: number } | null;
  calls: { pairs: Call; exchanges: Call; liq: Call };
  errors: { what: string; call: Call }[];
}

export async function liveInputs(coin: Coin): Promise<LiveInputs> {
  const [pairs, exchanges, liq] = await Promise.all([
    cmcGet("/v5/cryptocurrency/derivatives/market-pairs/list/latest", { crypto_id: coin.id, category: "perpetual", limit: 1000 }),
    cmcGet("/v5/exchange/derivatives/list", { limit: 500 }),
    cmcGet("/v5/derivatives/liquidations/cryptocurrency/list/latest", { limit: 250 }),
  ]);
  const errors: LiveInputs["errors"] = [];
  if (!pairs.r.ok) errors.push({ what: "perp markets and funding rates", call: pairs.call });
  if (!exchanges.r.ok) errors.push({ what: "exchange fees", call: exchanges.call });
  if (!liq.r.ok) errors.push({ what: "liquidations", call: liq.call });

  const pairRows = pairs.r.ok ? (pairs.r.data?.market_pairs ?? []).map((p: any) => pairRowFromCmc(p, coin.id)).filter((p: unknown): p is NonNullable<typeof p> => !!p) : [];
  const exRows = exchanges.r.ok ? (exchanges.r.data?.exchanges ?? []).map(exchangeRowFromCmc) : [];
  const liqRow = liq.r.ok ? (liq.r.data?.cryptocurrencies ?? []).find((c: any) => c.slug === coin.slug || c.crypto_id === coin.id) : null;
  const q = liqRow?.quotes?.[0];
  return {
    markets: pairs.r.ok ? onePerExchange(toVenueMarkets(pairRows, exRows)) : [],
    allPairs: pairRows.length,
    liq: q
      ? {
          long1h: q.long_liquidations_1h ?? 0, short1h: q.short_liquidations_1h ?? 0,
          long4h: q.long_liquidations_4h ?? 0, short4h: q.short_liquidations_4h ?? 0,
          long24h: q.long_liquidations_24h ?? 0, short24h: q.short_liquidations_24h ?? 0,
        }
      : null,
    calls: { pairs: pairs.call, exchanges: exchanges.call, liq: liq.call },
    errors,
  };
}

export interface ContextInputs {
  venues: Record<string, VenueInfo>;
  spot: SpotQuote | null;
  logo: string | null;
  marketLiq: MarketLiq | null;
  calls: { venues: Call | null; spot: Call; logo: Call; marketLiq: Call };
  errors: { what: string; call: Call }[];
}

/**
 * Context around the bill: each ranked venue's logo and own fee-schedule page (for VIP rates CMC
 * doesn't carry), the coin's spot price and logo, and market-wide liquidations to tell a crowded
 * coin from a market-wide flush. One credit each; venue and coin info cached 24h.
 */
export async function contextInputs(coin: Coin, venueSlugs: string[]): Promise<ContextInputs> {
  const slugs = [...new Set(venueSlugs)].sort();
  const [venues, spot, logo, marketLiq] = await Promise.all([
    slugs.length ? cmcGet("/v1/exchange/info", { slug: slugs.join(",") }, DAY_MS) : Promise.resolve(null),
    cmcGet("/v2/cryptocurrency/quotes/latest", { id: coin.id }),
    cmcGet("/v2/cryptocurrency/info", { id: coin.id }, DAY_MS),
    cmcGet("/v5/derivatives/liquidations/quotes/latest", {}),
  ]);
  const errors: ContextInputs["errors"] = [];
  if (venues && !venues.r.ok) errors.push({ what: "exchange info (fee-schedule links)", call: venues.call });
  if (!spot.r.ok) errors.push({ what: "spot price", call: spot.call });
  if (!marketLiq.r.ok) errors.push({ what: "market-wide liquidations", call: marketLiq.call });
  return {
    venues: venues?.r.ok ? parseExchangeInfo(venues.r.data) : {},
    spot: spot.r.ok ? parseQuote(spot.r.data, coin.id) : null,
    logo: logo.r.ok ? parseCoinLogo(logo.r.data, coin.id) : null,
    marketLiq: marketLiq.r.ok ? parseMarketLiq(marketLiq.r.data) : null,
    calls: { venues: venues?.call ?? null, spot: spot.call, logo: logo.call, marketLiq: marketLiq.call },
    errors,
  };
}
