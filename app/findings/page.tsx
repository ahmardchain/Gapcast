import Link from "next/link";
import { loadSnapshots } from "@/lib/archive";
import { COINS } from "@/lib/coins";
import { realizedForCoin, type CoinSideResult } from "@/lib/findings";
import { compactUsd, usd } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Findings — Gapcast" };

const SIZE = 1000;

export default async function Findings() {
  let snaps: ReturnType<typeof loadSnapshots> = [];
  let err: string | null = null;
  try {
    snaps = loadSnapshots(undefined, { slim: true });
  } catch (e: any) {
    err = String(e?.message ?? e);
  }
  const label = (sym: string) => COINS.find((c) => c.symbol === sym)?.label ?? sym;
  const results: CoinSideResult[] = [];
  for (const c of COINS)
    for (const side of ["long", "short"] as const) {
      const r = realizedForCoin(snaps, c.symbol, side, { sizeUsd: SIZE });
      if (r.gap != null) results.push(r);
    }
  results.sort((a, b) => b.gap! - a.gap!);
  // one row per coin (its bigger side)
  const perCoin = results.filter((r, i) => results.findIndex((x) => x.coin === r.coin) === i);
  const top = perCoin[0];
  const hours = top?.hours ?? (snaps.length > 1 ? (Date.parse(snaps.at(-1)!.run) - Date.parse(snaps[0].run)) / 3_600_000 : 0);
  const fullDay = hours >= 24;
  const window = hours >= 48 ? `${(hours / 24).toFixed(1)} days` : `${hours.toFixed(0)} hours`;

  return (
    <>
      <h1>Findings from our funding archive</h1>
      <p className="lede">
        CoinMarketCap gives the current funding rate but no history, so we record every venue&apos;s rate each hour. This page replays those hourly readings over the time that passed, instead of projecting one reading forward.
      </p>

      {err && <div className="alert err">Archive could not be read: {err}</div>}
      {!fullDay && !err && (
        <div className="alert info">
          The archive covers {window} so far ({snaps.length} snapshots). The headline is provisional until it covers a full day.
        </div>
      )}

      {top && top.cheapest && top.priciest ? (
        <section className="verdict">
          <div className="big">
            Same {usd(SIZE, 0)} {label(top.coin)} {top.side}, held for the last {window}: <b>{usd(top.cheapest.total)}</b> on {top.cheapest.name} vs <b>{usd(top.priciest.total)}</b> on{" "}
            {top.priciest.name}.
          </div>
          <p>
            A {usd(top.gap)} gap between two liquid venues (open interest {compactUsd(top.cheapest.meanOiUsd)} and {compactUsd(top.priciest.meanOiUsd)}), from funding accrued at each hour&apos;s reported rate, plus fees.
            That is {((top.gap! / SIZE) * 100).toFixed(2)}% of the position; of the gap, {usd(top.priciest.funding - top.cheapest.funding)} is funding and{" "}
            {usd(top.priciest.fees - top.cheapest.fees)} is fees.{" "}
            <Link href={`/?coin=${label(top.coin)}&side=${top.side}&size=${SIZE}&days=7`}>See today&apos;s bill for this position →</Link>
          </p>
        </section>
      ) : (
        !err && <div className="alert info">Not enough archived data yet to compare venues.</div>
      )}

      <h2>Biggest gap per coin ({usd(SIZE, 0)} position, accrued from hourly readings)</h2>
      <div className="scroll">
        <table className="plain">
          <thead>
            <tr>
              <th>Coin</th>
              <th>Side</th>
              <th>Cheapest</th>
              <th className="num">Cost</th>
              <th>Most expensive</th>
              <th className="num">Cost</th>
              <th className="num">Gap</th>
            </tr>
          </thead>
          <tbody>
            {perCoin.map((r) => (
              <tr key={r.coin}>
                <td>
                  <Link href={`/?coin=${label(r.coin)}&side=${r.side}&size=${SIZE}&days=7`}>{label(r.coin)}</Link>
                </td>
                <td>{r.side}</td>
                <td>{r.cheapest!.name}</td>
                <td className={`num ${r.cheapest!.total < 0 ? "good" : ""}`}>{usd(r.cheapest!.total)}</td>
                <td>{r.priciest!.name}</td>
                <td className="num">{usd(r.priciest!.total)}</td>
                <td className="num">
                  <b>{usd(r.gap)}</b>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>Method</h2>
      <div className="panel small">
        <ul style={{ margin: 0, paddingLeft: 18 }}>
          <li>
            Window: {snaps[0]?.run ?? "—"} → {snaps.at(-1)?.run ?? "—"} ({snaps.length} snapshots). Some hours were missed early on (before 2026-12-05 07:54 UTC); for each gap between snapshots we
            assume the last recorded rate applied for the elapsed time.
          </li>
          <li>Funding accrued between snapshots = size × rate × (hours elapsed ÷ venue funding interval). Longs pay positive rates; shorts pay negative rates.</li>
          <li>
            This is an estimate. CMC&apos;s rate is each venue&apos;s current (predicted) rate, which moves during the interval; venues charge it only at fixed settlement times, so the amount
            actually settled can differ from an hourly average. A short-lived spike can count here but never be settled.
          </li>
          <li>Fees = size × the venue&apos;s base taker fee (as reported to CMC) × 2.</li>
          <li>
            Venues compared: funding interval known, fee reported (not 0/0 or a suspected fraction), a rate in at least 80% of snapshots, and average open interest of at least $50M. Only pairs of venues
            with similar liquidity (within 10× open interest) are compared for the gap.
          </li>
          <li>Each venue&apos;s best stablecoin-margined pair (USDT, then USDC, then USD) by open interest.</li>
          <li>
            Raw data: <code>data/archive/derivatives/*.jsonl.gz</code> in the repo, each line with the CMC request receipt and response hash. See <Link href="/receipts">receipts</Link>.
          </li>
        </ul>
      </div>
    </>
  );
}
