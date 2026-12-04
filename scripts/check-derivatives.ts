/**
 * Step 0 plan check: call every derivatives / liquidations endpoint (plus the supporting
 * ones) for BTC, ETH, SOL on our key. Saves raw bodies (no headers, no key) to
 * data/probe-derivatives/ and prints status, credits and fields.
 *
 *   npm run check:derivatives
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient, type Params } from "../lib/cmc";

const OUT = join(process.cwd(), "data", "probe-derivatives");
mkdirSync(OUT, { recursive: true });
const client = createClient();
let seq = 0;
const rows: Record<string, unknown>[] = [];

function keysDeep(o: any, prefix = "", depth = 0): string[] {
  if (!o || typeof o !== "object" || depth > 3) return [];
  const x = Array.isArray(o) ? o[0] : o;
  if (!x || typeof x !== "object") return [];
  return Object.keys(x).flatMap((k) => {
    const v = x[k];
    const p = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object") {
      const inner = keysDeep(v, p, depth + 1);
      return inner.length ? inner : [p];
    }
    return [p];
  });
}

async function call(name: string, endpoint: string, params: Params = {}) {
  const r = await client.get(endpoint, params);
  seq++;
  const file = `${String(seq).padStart(2, "0")}_${name}.json`;
  writeFileSync(join(OUT, file), JSON.stringify({ receipt: r.receipt, body: r.body }, null, 1));
  rows.push({
    call: name,
    endpoint,
    http: r.receipt.http_status,
    ok: r.ok ? "yes" : "no",
    credits: r.receipt.credit_count,
    err: r.ok ? "" : `${r.receipt.error_code} ${String(r.receipt.error_message ?? "").slice(0, 60)}`,
  });
  return r;
}

async function main() {
  await call("key_info", "/v1/key/info");
  const exList = await call("exchange_derivatives_list", "/v5/exchange/derivatives/list", { limit: 200 });
  for (const sym of ["BTC", "ETH", "SOL"]) {
    await call(`crypto_deriv_pairs_${sym}`, "/v5/cryptocurrency/derivatives/market-pairs/list/latest", { crypto_symbol: sym, category: "perpetual", limit: 1000 });
  }
  await call("exchange_deriv_pairs_binance", "/v5/exchange/derivatives/market-pairs/list/latest", { exchange_slug: "binance", category: "perpetual", limit: 20 });
  await call("liq_total", "/v5/derivatives/liquidations/quotes/latest");
  await call("liq_by_exchange", "/v5/derivatives/liquidations/exchange/list/latest", { limit: 250 });
  await call("liq_by_crypto", "/v5/derivatives/liquidations/cryptocurrency/list/latest", { symbol: "BTC,ETH,SOL" });
  await call("quotes_latest", "/v2/cryptocurrency/quotes/latest", { symbol: "BTC,ETH,SOL" });
  await call("exchange_info", "/v1/exchange/info", { slug: "binance,bybit,okx" });
  await call("key_info_after", "/v1/key/info");
  console.table(rows);
  console.log("exchange list fields:", keysDeep(exList.body?.data).join(", "));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
