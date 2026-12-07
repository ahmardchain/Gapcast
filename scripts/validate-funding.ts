/**
 * One-time validation (not a data source): is CMC's `funding_rate` the venue's raw
 * per-interval rate, or already normalised (e.g. to 8h)? Compares CMC with each venue's
 * own public funding endpoint at the same moment, for BTC / ETH / SOL, and records the
 * venue's funding interval. Writes data/validation/funding-check-<time>.json.
 *
 *   npm run validate:funding
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "../lib/cmc";

const COINS = ["BTC", "ETH", "SOL"];
const cmc = createClient();

async function j(url: string, init?: RequestInit): Promise<any> {
  const r = await fetch(url, init);
  if (!r.ok) throw new Error(`${url} -> HTTP ${r.status}`);
  return r.json();
}

type VenueRate = { rate: number; intervalHours: number | null; source: string; note?: string };

const venues: Record<string, { cmcSlug: string; cmcQuote: string[]; get: (c: string) => Promise<VenueRate> }> = {
  binance: {
    cmcSlug: "binance",
    cmcQuote: ["USDT"],
    async get(c) {
      const sym = `${c}USDT`;
      const p = await j(`https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${sym}`);
      const info: any[] = await j(`https://fapi.binance.com/fapi/v1/fundingInfo`);
      const adj = info.find((x) => x.symbol === sym);
      return { rate: Number(p.lastFundingRate), intervalHours: adj ? Number(adj.fundingIntervalHours) : 8, source: `fapi/v1/premiumIndex?symbol=${sym}`, note: adj ? "interval from fundingInfo" : "not in fundingInfo => default 8h" };
    },
  },
  bybit: {
    cmcSlug: "bybit",
    cmcQuote: ["USDT"],
    async get(c) {
      const sym = `${c}USDT`;
      const t = await j(`https://api.bybit.com/v5/market/tickers?category=linear&symbol=${sym}`);
      const i = await j(`https://api.bybit.com/v5/market/instruments-info?category=linear&symbol=${sym}`);
      const mins = Number(i.result?.list?.[0]?.fundingInterval);
      return { rate: Number(t.result.list[0].fundingRate), intervalHours: mins ? mins / 60 : null, source: `v5/market/tickers?symbol=${sym}` };
    },
  },
  okx: {
    cmcSlug: "okx",
    cmcQuote: ["USDT"],
    async get(c) {
      const inst = `${c}-USDT-SWAP`;
      const f = await j(`https://www.okx.com/api/v5/public/funding-rate?instId=${inst}`);
      const d = f.data[0];
      const hours = d.nextFundingTime && d.fundingTime ? (Number(d.nextFundingTime) - Number(d.fundingTime)) / 3_600_000 : null;
      return { rate: Number(d.fundingRate), intervalHours: hours, source: `api/v5/public/funding-rate?instId=${inst}` };
    },
  },
  hyperliquid: {
    cmcSlug: "hyperliquid",
    cmcQuote: ["USDC"],
    async get(c) {
      const [meta, ctxs] = await j("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "metaAndAssetCtxs" }) });
      const idx = meta.universe.findIndex((u: any) => u.name === c);
      return { rate: Number(ctxs[idx].funding), intervalHours: 1, source: "info {type: metaAndAssetCtxs}", note: "Hyperliquid funds hourly (docs)" };
    },
  },
  "dydx-v4": {
    cmcSlug: "dydx-v4",
    cmcQuote: ["USD"],
    async get(c) {
      const t = `${c}-USD`;
      const m = await j(`https://indexer.dydx.trade/v4/perpetualMarkets?ticker=${t}`);
      return { rate: Number(m.markets[t].nextFundingRate), intervalHours: 1, source: `v4/perpetualMarkets?ticker=${t}`, note: "dYdX v4 funds hourly (docs); nextFundingRate is the predicted rate" };
    },
  },
};

async function main() {
  const at = new Date().toISOString();
  const cmcPairs: Record<string, any[]> = {};
  for (const c of COINS) {
    const r = await cmc.get("/v5/cryptocurrency/derivatives/market-pairs/list/latest", { crypto_symbol: c, category: "perpetual", limit: 1000 });
    cmcPairs[c] = r.ok ? r.data.market_pairs.filter((p: any) => p.market_pair_base?.symbol === c) : [];
  }
  const rows: any[] = [];
  for (const [venue, v] of Object.entries(venues)) {
    for (const c of COINS) {
      const p = cmcPairs[c].find((x) => x.exchange?.exchange_slug === v.cmcSlug && v.cmcQuote.includes(x.market_pair_quote?.symbol));
      const cmcRate = p?.exchange_reported_quotes?.[0]?.funding_rate ?? null;
      let venueRate: VenueRate | null = null;
      let error: string | null = null;
      try {
        venueRate = await v.get(c);
      } catch (e: any) {
        error = String(e?.message ?? e);
      }
      const ratio = cmcRate != null && venueRate && venueRate.rate !== 0 ? cmcRate / venueRate.rate : null;
      rows.push({
        venue, coin: c, cmc_pair: p?.market_pair_symbol ?? null, cmc_funding_rate: cmcRate, cmc_last_updated: p?.exchange_reported_quotes?.[0]?.last_updated ?? null,
        venue_rate: venueRate?.rate ?? null, venue_interval_hours: venueRate?.intervalHours ?? null, venue_source: venueRate?.source ?? null, note: venueRate?.note ?? null,
        ratio_cmc_over_venue: ratio, error,
      });
    }
  }
  const out = join(process.cwd(), "data", "validation");
  mkdirSync(out, { recursive: true });
  const file = join(out, `funding-check-${at.replace(/[:.]/g, "-")}.json`);
  writeFileSync(file, JSON.stringify({ checked_at: at, rows }, null, 1) + "\n");
  console.table(rows.map((r) => ({ venue: r.venue, coin: r.coin, cmc: r.cmc_funding_rate, venue_rate: r.venue_rate, ratio: r.ratio_cmc_over_venue?.toFixed(3) ?? "—", interval_h: r.venue_interval_hours, err: r.error?.slice(0, 50) ?? "" })));
  console.log("saved", file.replace(process.cwd() + "/", ""));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
