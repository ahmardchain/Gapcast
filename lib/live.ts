/**
 * Server-only CMC access for the web app: a 60-second in-memory cache in front of the CMC
 * client, and a log of every real call (receipt + sha256 of the response) for /receipts.
 * The API key is read from CMC_API_KEY on the server and never sent to the browser.
 */
import "server-only";
import { createHash } from "node:crypto";
import { createClient, curlFor, type CmcResult, type Params, type Receipt } from "./cmc";
import { type Coin } from "./coins";
import { onePerExchange, type VenueMarket } from "./cost";
import { exchangeRowFromCmc, pairRowFromCmc, toVenueMarkets } from "./markets";

export const TTL_MS = 60_000;

export interface Call {
  id: string; // stable for (endpoint, params, requested_at)
  receipt: Receipt;
  sha256: string;
  cached: boolean;
  cmcTimestamp: string | null;
  curl: string;
}

type State = { cache: Map<string, { at: number; r: CmcResult; call: Call }>; log: Call[] };
const g = globalThis as unknown as { __gapcast?: State };
const state: State = (g.__gapcast ??= { cache: new Map(), log: [] });
const client = createClient();

export function sha256(body: unknown) {
  return createHash("sha256").update(JSON.stringify(body)).digest("hex");
}

export const ALLOWED = new Set([
  "/v5/cryptocurrency/derivatives/market-pairs/list/latest",
  "/v5/exchange/derivatives/list",
  "/v5/derivatives/liquidations/cryptocurrency/list/latest",
  "/v1/key/info",
]);

export async function cmcGet(endpoint: string, params: Params, ttl = TTL_MS): Promise<{ r: CmcResult; call: Call }> {
  if (!ALLOWED.has(endpoint)) throw new Error(`endpoint not allowed: ${endpoint}`);
  const key = endpoint + "?" + new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();
  const hit = state.cache.get(key);
  if (hit && Date.now() - hit.at < ttl && hit.r.ok) return { r: hit.r, call: { ...hit.call, cached: true } };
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
  state.log.unshift(call);
  state.log.length = Math.min(state.log.length, 200);
  return { r, call };
}

/** Body of a cached call by id (for the "View raw" drawer). */
export function rawById(id: string): { call: Call; body: unknown } | null {
  for (const v of state.cache.values()) if (v.call.id === id) return { call: v.call, body: v.r.body };
  return null;
}

export function callLog(): Call[] {
  return state.log;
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
    cmcGet("/v5/cryptocurrency/derivatives/market-pairs/list/latest", { crypto_slug: coin.slug, category: "perpetual", limit: 1000 }),
    cmcGet("/v5/exchange/derivatives/list", { limit: 500 }),
    cmcGet("/v5/derivatives/liquidations/cryptocurrency/list/latest", { limit: 250 }),
  ]);
  const errors: LiveInputs["errors"] = [];
  if (!pairs.r.ok) errors.push({ what: "perp markets and funding rates", call: pairs.call });
  if (!exchanges.r.ok) errors.push({ what: "exchange fees", call: exchanges.call });
  if (!liq.r.ok) errors.push({ what: "liquidations", call: liq.call });

  const pairRows = pairs.r.ok ? (pairs.r.data?.market_pairs ?? []).map((p: any) => pairRowFromCmc(p, coin.id)).filter(Boolean) : [];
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
