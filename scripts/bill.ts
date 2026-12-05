/**
 * Print the bill for a position from the latest archived snapshot (no API calls).
 *   npx tsx scripts/bill.ts SOL long 1000 168
 */
import { loadSnapshots } from "../lib/archive";
import { buildBill, onePerExchange, type Side } from "../lib/cost";
import { toVenueMarkets } from "../lib/markets";

const [coin = "SOL", side = "long", size = "1000", hours = "168"] = process.argv.slice(2);
const snaps = loadSnapshots();
const s = snaps.at(-1)!;
const markets = onePerExchange(toVenueMarkets(s.pairs[coin] ?? [], s.exchanges));
const bill = buildBill(markets, coin, { side: side as Side, sizeUsd: +size, holdHours: +hours }, { now: new Date(s.run), staleMinutes: 120 });
const f = (x: number | null) => (x == null ? "—" : (x < 0 ? "-$" : "$") + Math.abs(x).toFixed(2));
console.log(`${coin} ${side} $${size} for ${hours}h — snapshot ${s.run} (${snaps.length} snapshots)`);
console.table(
  bill.ranked.map((c) => ({
    venue: c.market.exchangeName, pair: c.market.pair, rate: c.market.fundingRate, ivl: c.intervalHours,
    oi: Math.round((c.market.oiUsd ?? 0) / 1e6) + "M", fees: f(c.fees), funding: f(c.funding), total: f(c.total),
  })),
);
console.log("spread", f(bill.spread), "| thin:", bill.thin.length, "| unranked:", bill.unranked.length);
const reasons: Record<string, number> = {};
for (const c of bill.unranked) for (const e of c.exclusions) reasons[e] = (reasons[e] ?? 0) + 1;
console.log(reasons);
console.log(
  "unranked with OI > $50M:",
  bill.unranked.filter((c) => (c.market.oiUsd ?? 0) > 5e7).map((c) => `${c.market.exchangeSlug}(${Math.round(c.market.oiUsd! / 1e6)}M:${c.exclusions.join("+")})`).join(", "),
);
