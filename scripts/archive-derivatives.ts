/**
 * Hourly derivatives archiver (append-only JSONL). CMC has no funding-rate history
 * endpoint, so every hour we don't record is gone for good.
 *
 *   npm run archive:derivatives
 *
 * Each run appends one gzip member to data/archive/derivatives/YYYY-MM-DD.jsonl.gz (UTC date;
 * concatenated gzip members: `zcat file | jq` reads every line):
 *   { kind: "exchanges", ... }    /v5/exchange/derivatives/list        fees, OI, liquidity score
 *   { kind: "pairs", coin, ... }  /v5/cryptocurrency/derivatives/market-pairs/list/latest (perpetual)
 *   { kind: "liq_crypto", ... }   /v5/derivatives/liquidations/cryptocurrency/list/latest
 *   { kind: "liq_exchange", ... } /v5/derivatives/liquidations/exchange/list/latest
 *   { kind: "venue_pairs", venue, page, ... } /v5/exchange/derivatives/market-pairs/list/latest
 *       every perp on each venue we can rank (since 2026-12-07), paged by 1000
 * Every line carries the receipt (endpoint, params, time, credits) and a sha256 of the raw body.
 * Raw values only: no interpretation, no interval assumptions.
 */
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join } from "node:path";
import { archiveFiles, readLines } from "../lib/archive";
import { createClient, type CmcResult, type Params } from "../lib/cmc";
import { fetchAllPages, PAGE_LIMIT, VENUE_PAIRS_ENDPOINT, venuePairRowFromCmc } from "../lib/venuePairs";
import { RANKABLE_VENUES } from "../lib/venues";

/** Top-20 perp coins by slug (frozen at archive start, 2026-12-04; slugs avoid symbol clashes). */
export const ARCHIVE_COINS = [
  "bitcoin", "ethereum", "solana", "xrp", "bnb", "dogecoin", "cardano", "tron", "chainlink", "avalanche",
  "sui", "litecoin", "toncoin", "polkadot-new", "hyperliquid", "bitcoin-cash", "near-protocol", "aptos", "stellar", "pepe",
];

const client = createClient();
const runAt = new Date().toISOString();

// Two schedulers can fire in the same hour (GitHub's cron, which drops runs, and a backup).
// Skip when the last reading is under MIN_GAP_MIN old, so each hour has one reading.
const MIN_GAP_MIN = 40;
const lastFile = archiveFiles().at(-1);
const lastRun: string | undefined = lastFile ? readLines(lastFile).at(-1)?.run : undefined;
if (lastRun && !process.argv.includes("--force") && Date.parse(runAt) - Date.parse(lastRun) < MIN_GAP_MIN * 60_000) {
  console.log(`skip: last run ${lastRun} is under ${MIN_GAP_MIN} minutes old`);
  process.exit(0);
}
const file = join(process.cwd(), "data", "archive", "derivatives", `${runAt.slice(0, 10)}.jsonl.gz`);
mkdirSync(join(process.cwd(), "data", "archive", "derivatives"), { recursive: true });
let credits = 0;
let failures = 0;

function sha256(body: unknown) {
  return createHash("sha256").update(JSON.stringify(body)).digest("hex");
}

async function get(endpoint: string, params: Params) {
  const r = await client.get(endpoint, params);
  credits += r.receipt.credit_count ?? 0;
  if (!r.ok) failures++;
  return r;
}

const lines: string[] = [];
function write(kind: string, r: CmcResult, payload: Record<string, unknown>) {
  const line = {
    kind,
    run: runAt,
    ok: r.ok,
    receipt: r.receipt,
    response_sha256: sha256(r.body),
    ...(r.ok ? payload : { error: { http: r.receipt.http_status, code: r.receipt.error_code, message: r.receipt.error_message } }),
  };
  lines.push(JSON.stringify(line));
}

async function main() {
  const ex = await get("/v5/exchange/derivatives/list", { limit: 500 });
  write("exchanges", ex, {
    exchanges: (ex.data?.exchanges ?? []).map((e: any) => {
      const q = e.quotes?.[0] ?? {};
      return {
        id: e.exchange_id, slug: e.exchange_slug, name: e.exchange_name, rank: e.rank,
        maker_fees: q.maker_fees ?? null, taker_fees: q.taker_fees ?? null,
        oi_usd: q.open_interest_usd ?? null, deriv_vol_usd: q.derivative_volume_usd ?? null,
        liquidity_score: e.liquidity_score ?? null, exchange_score: e.exchange_score ?? null, last_updated: q.last_updated ?? e.last_updated,
      };
    }),
  });

  for (const slug of ARCHIVE_COINS) {
    const r = await get("/v5/cryptocurrency/derivatives/market-pairs/list/latest", { crypto_slug: slug, category: "perpetual", limit: 1000 });
    const d = r.data ?? {};
    write("pairs", r, {
      coin: { slug, id: d.crypto_id, symbol: d.symbol },
      pairs: (d.market_pairs ?? [])
        .filter((p: any) => p.market_pair_base?.crypto_id === d.crypto_id) // drop pairs where the coin is only the quote
        .map((p: any) => {
          const er = p.exchange_reported_quotes?.[0] ?? {};
          const q = p.quotes?.[0] ?? {};
          return {
            ex: p.exchange?.exchange_slug, ex_id: p.exchange?.exchange_id, market_id: p.market_id, pair: p.market_pair_symbol,
            quote: p.market_pair_quote?.symbol, funding_rate: er.funding_rate ?? null, price: q.price ?? null,
            index_price: er.index_price ?? null, index_basis: er.index_basis ?? null, oi_usd: q.open_interest ?? null,
            vol_usd: q.volume_24h ?? null, exclusions: p.exclusions ?? [], outlier: p.outlier_detected ?? false, last_updated: er.last_updated ?? q.last_updated,
          };
        }),
    });
  }

  // every perp on each venue we can rank (one paged call per venue)
  const exIds = new Map<string, number>((ex.data?.exchanges ?? []).map((e: any) => [e.exchange_slug, e.exchange_id]));
  for (const slug of RANKABLE_VENUES) {
    const { pages } = await fetchAllPages(
      (start, limit) => get(VENUE_PAIRS_ENDPOINT, { exchange_slug: slug, category: "perpetual", start, limit }),
      (r) => r.data?.market_pairs?.length ?? 0,
      PAGE_LIMIT,
    );
    pages.forEach((r, i) => {
      const d = r.data ?? {};
      const venue = { slug, id: d.exchange_id ?? exIds.get(slug), name: d.exchange_name };
      write("venue_pairs", r, {
        venue,
        page: i + 1,
        num_market_pairs: d.num_market_pairs ?? null,
        pairs: (d.market_pairs ?? []).map((p: any) => venuePairRowFromCmc(p, { slug, id: venue.id })).filter(Boolean),
      });
    });
  }

  const liqC = await get("/v5/derivatives/liquidations/cryptocurrency/list/latest", { limit: 250 });
  write("liq_crypto", liqC, {
    rows: (liqC.data?.cryptocurrencies ?? []).map((c: any) => { const { symbol: quote_symbol, crypto_id: quote_id, ...q } = c.quotes?.[0] ?? {}; return { ...q, quote_symbol, id: c.crypto_id, symbol: c.symbol, slug: c.slug }; }),
  });
  const liqE = await get("/v5/derivatives/liquidations/exchange/list/latest", { limit: 250 });
  write("liq_exchange", liqE, {
    rows: (liqE.data?.exchanges ?? []).map((e: any) => { const { symbol: quote_symbol, crypto_id: quote_id, ...q } = e.quotes?.[0] ?? {}; return { ...q, quote_symbol, id: e.exchange_id ?? e.id, slug: e.slug, name: e.name }; }),
  });

  appendFileSync(file, gzipSync(lines.join("\n") + "\n"));
  console.log(JSON.stringify({ run: runAt, file: file.replace(process.cwd() + "/", ""), credits, failures }));
  if (failures) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
