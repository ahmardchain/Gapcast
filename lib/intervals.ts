/**
 * Per-contract funding intervals, read from each venue's own public API.
 *
 * CMC returns a funding rate per perp but no funding interval, and the interval varies by
 * contract: on 2026-12-07 about 40% of USDT perps on Gate, MEXC, KuCoin, Bitget, BingX and
 * OKX settled every 4h, a few every 1h, the rest every 8h. A per-venue default would misstate
 * funding by 2x or more for those contracts, so we look the interval up per contract.
 *
 * scripts/fetch-intervals.ts fetches the venue endpoints below and writes
 * data/intervals/latest.json; this module only parses and looks up (pure, testable).
 */

export type IntervalBasis = "venue_api" | "venue_rule" | "consensus";

export interface VenueIntervals {
  source: string; // URL we fetched
  fetched_at: string | null;
  ok: boolean;
  error?: string;
  /** "BASE/QUOTE" (venue's own base symbol, upper case) -> hours */
  hours: Record<string, number>;
}

export interface IntervalTable {
  generated_at: string;
  venues: Record<string, VenueIntervals>;
}

/** Venues whose interval API we read (CMC exchange_slug -> endpoint). */
export const INTERVAL_SOURCES: Record<string, string> = {
  okx: "https://www.okx.com/api/v5/public/funding-rate?instId=ANY",
  gate: "https://api.gateio.ws/api/v4/futures/usdt/contracts",
  mexc: "https://contract.mexc.com/api/v1/contract/funding_rate",
  kucoin: "https://api-futures.kucoin.com/api/v1/contracts/active",
  bitget: "https://api.bitget.com/api/v2/mix/market/current-fund-rate?productType=usdt-futures",
  bingx: "https://open-api.bingx.com/openApi/swap/v2/quote/premiumIndex",
  htx: "https://api.hbdm.com/linear-swap-api/v1/swap_contract_info",
};

/** Venues with one interval for every contract, from the venue's docs. */
export const VENUE_RULES: Record<string, { hours: number; source: string }> = {
  hyperliquid: { hours: 1, source: "https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding (every perp funds hourly; CMC's rate matched Hyperliquid's own hourly rate on 2026-12-05)" },
};

/**
 * Venues whose API blocks our servers (Binance HTTP 451, Bybit HTTP 403 by region). Their
 * default is 8h but many of their altcoin perps settle every 4h, so we only assume 8h when the
 * coin settles every 8h on every venue we can check that lists it (at least two).
 */
export const CONSENSUS_VENUES: Record<string, { hours: number; source: string }> = {
  binance: { hours: 8, source: "https://www.binance.com/en/support/faq/introduction-to-binance-futures-funding-rates-360033525031 (fapi.binance.com returns HTTP 451 to our servers)" },
  bybit: { hours: 8, source: "https://www.bybit.com/en/help-center/article/Introduction-to-Funding-Rate (api.bybit.com returns HTTP 403 to our servers)" },
};

const up = (s: unknown) => String(s ?? "").trim().toUpperCase();
const key = (base: unknown, quote: unknown) => `${up(base)}/${up(quote)}`;
const pos = (h: number) => (Number.isFinite(h) && h > 0 ? Math.round(h * 1000) / 1000 : null);

function splitSym(sym: string, sep: string): [string, string] | null {
  const parts = up(sym).split(sep);
  return parts.length >= 2 ? [parts[0], parts[1]] : null;
}

/** Parse one venue's response body into "BASE/QUOTE" -> hours. Unknown shapes return {}. */
export function parseVenueIntervals(slug: string, body: any): Record<string, number> {
  const out: Record<string, number> = {};
  const put = (base: string, quote: string, h: number | null) => {
    if (base && quote && h != null) out[key(base, quote)] = h;
  };
  switch (slug) {
    case "okx":
      for (const d of body?.data ?? []) {
        const s = splitSym(d.instId, "-"); // BTC-USDT-SWAP
        if (!s || !String(d.instId).endsWith("-SWAP")) continue;
        const a = Number(d.fundingTime), b = Number(d.prevFundingTime), n = Number(d.nextFundingTime);
        put(s[0], s[1], pos(b > 0 ? (a - b) / 3.6e6 : (n - a) / 3.6e6));
      }
      break;
    case "gate":
      for (const d of Array.isArray(body) ? body : []) {
        const s = splitSym(d.name, "_"); // BTC_USDT
        if (s) put(s[0], s[1], pos(Number(d.funding_interval) / 3600));
      }
      break;
    case "mexc":
      for (const d of body?.data ?? []) {
        const s = splitSym(d.symbol, "_");
        if (s) put(s[0], s[1], pos(Number(d.collectCycle)));
      }
      break;
    case "kucoin":
      for (const d of body?.data ?? []) {
        if (d.type && d.type !== "FFWCSX") continue; // perpetuals only
        put(up(d.baseCurrency), up(d.quoteCurrency), pos(Number(d.currentFundingRateGranularity ?? d.fundingRateGranularity) / 3.6e6));
      }
      break;
    case "bitget":
      for (const d of body?.data ?? []) {
        const sym = up(d.symbol);
        if (!sym.endsWith("USDT")) continue;
        put(sym.slice(0, -4), "USDT", pos(Number(d.fundingRateInterval)));
      }
      break;
    case "bingx":
      for (const d of body?.data ?? []) {
        const s = splitSym(d.symbol, "-");
        if (s) put(s[0], s[1], pos(Number(d.fundingIntervalHours)));
      }
      break;
    case "htx":
      for (const d of body?.data ?? []) {
        if (d.business_type && d.business_type !== "swap") continue;
        const s = splitSym(d.contract_code, "-");
        if (s) put(s[0], s[1], pos(Number(d.settlement_period)));
      }
      break;
  }
  return out;
}

/** Base symbols to try for a market: the venue's own symbol first, then CMC's, then without a 1000x prefix. */
export function baseCandidates(base: string, exchangeSymbol?: string | null): string[] {
  const c = [exchangeSymbol, base].filter(Boolean).map(up);
  for (const s of [...c]) {
    const m = /^(10{3,}|1M|K)([A-Z0-9].*)$/.exec(s);
    if (m) c.push(m[2]);
  }
  if (c.includes("BTC")) c.push("XBT"); // KuCoin calls bitcoin XBT
  if (c.includes("XBT")) c.push("BTC");
  return [...new Set(c)];
}

export interface IntervalLookup {
  hours: number;
  basis: IntervalBasis;
  source: string;
}

/** Interval for one market, or null when we can't say (the venue is then shown but not ranked). */
export function lookupInterval(
  table: IntervalTable,
  slug: string,
  base: string,
  quote: string,
  exchangeSymbol?: string | null,
): IntervalLookup | null {
  const rule = VENUE_RULES[slug];
  if (rule) return { hours: rule.hours, basis: "venue_rule", source: rule.source };

  const v = table.venues[slug];
  if (v) {
    for (const b of baseCandidates(base, exchangeSymbol)) {
      const h = v.hours[key(b, quote)];
      if (h) return { hours: h, basis: "venue_api", source: `${v.source} (fetched ${v.fetched_at})` };
    }
    return null;
  }

  const cons = CONSENSUS_VENUES[slug];
  if (cons) {
    const seen: number[] = [];
    for (const [s, vv] of Object.entries(table.venues)) {
      if (!vv.ok) continue;
      for (const b of baseCandidates(base, null)) {
        const h = vv.hours[key(b, "USDT")];
        if (h) {
          seen.push(h);
          break;
        }
      }
      void s;
    }
    if (seen.length >= 2 && seen.every((h) => h === cons.hours))
      return { hours: cons.hours, basis: "consensus", source: `${cons.source}; this coin settles every ${cons.hours}h on all ${seen.length} venues we can check` };
    return null;
  }
  return null;
}

/** Share of contracts per interval, per venue (for the README and /findings). */
export function intervalMix(table: IntervalTable): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const [slug, v] of Object.entries(table.venues)) {
    const m: Record<string, number> = {};
    for (const h of Object.values(v.hours)) m[`${h}h`] = (m[`${h}h`] ?? 0) + 1;
    out[slug] = m;
  }
  return out;
}
