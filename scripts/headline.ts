/** Print the realized-funding headline and the biggest per-coin gaps from the archive. */
import { loadSnapshots } from "../lib/archive";
import { COINS } from "../lib/coins";
import { realizedForCoin, type CoinSideResult } from "../lib/findings";

const snaps = loadSnapshots(undefined, { slim: true });
console.log(`snapshots ${snaps.length}: ${snaps[0]?.run} -> ${snaps.at(-1)?.run}`);
const rows: CoinSideResult[] = [];
for (const c of COINS)
  for (const side of ["long", "short"] as const) {
    const r = realizedForCoin(snaps, c.symbol, side, { sizeUsd: 1000 });
    if (r.gap != null) rows.push(r);
  }
rows.sort((a, b) => b.gap! - a.gap!);
const m = (x: number) => `${(x / 1e6).toFixed(0)}M`;
for (const r of rows.slice(0, 12)) {
  const c = r.cheapest!, p = r.priciest!;
  console.log(
    `${r.coin.padEnd(6)} ${r.side.padEnd(5)} gap $${r.gap!.toFixed(2)} over ${r.hours?.toFixed(1)}h | ` +
      `cheapest ${c.name} $${c.total.toFixed(2)} (funding ${c.funding.toFixed(2)}, fees ${c.fees.toFixed(2)}, OI ${m(c.meanOiUsd)}) | ` +
      `priciest ${p.name} $${p.total.toFixed(2)} (funding ${p.funding.toFixed(2)}, fees ${p.fees.toFixed(2)}, OI ${m(p.meanOiUsd)})`,
  );
}
