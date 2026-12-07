import { readFileSync } from "node:fs";
import { join } from "node:path";
import Link from "next/link";
import { compactUsd, usd } from "@/lib/format";
import { headlineQuote } from "@/lib/readmeBlock";

export const dynamic = "force-dynamic";
export const metadata = { title: "Findings — Gapcast" };

const REPO = "https://github.com/ahmardchain/Gapcast/blob/main";
const LABEL: Record<string, string> = { GRAM: "TON" };
const label = (s: string) => LABEL[s] ?? s;

type Leg = { slug: string; name: string; pair: string; intervalH: number; takerPct: number; meanOiUsd: number; meanVolUsd: number; settlements: number; expected: number; fees: number; funding: number; total: number; annualPct: number };
type Gap = { coin: string; side: "long" | "short"; sizeUsd: number; from: string; to: string; days: number; venues: Leg[]; cheapest: Leg | null; priciest: Leg | null; gap: number | null; gapFunding: number | null; gapFees: number | null; skipped: Record<string, { count: number; venues?: string[] }> };
type Spread = { coin: string; venues: number; low: { name: string; annualPct: number }; high: { name: string; annualPct: number }; spreadPct: number };
type Persist = { coin: string; side: string; hours: number; counts: { name: string; hours: number }[]; changes: number };

function load(): any {
  return JSON.parse(readFileSync(join(process.cwd(), "data", "findings", "findings.json"), "utf8"));
}

const pctA = (x: number | null | undefined, d = 1) => (x == null ? "—" : `${x.toFixed(d)}%`);
const utc = (s: string) => s.replace("T", " ").slice(0, 16) + " UTC";
const dur = (days: number) => (days >= 2 ? `${days.toFixed(1)} days` : `${(days * 24).toFixed(0)} hours`);

export default function Findings() {
  let f: any = null;
  let err: string | null = null;
  try {
    f = load();
  } catch (e: any) {
    err = String(e?.message ?? e);
  }
  if (!f)
    return (
      <>
        <h1>Findings from our funding archive</h1>
        <div className="alert err">data/findings/findings.json could not be read: {err}. Run <code>npm run findings</code>.</div>
      </>
    );

  const h: Gap | null = f.headline;
  const holding: Gap[] = f.holding;
  const sp = f.spread;
  const di = f.data_issues;
  const win = f.inputs.windows.holding_and_persistence;

  return (
    <>
      <h1>Findings from our funding archive</h1>
      <p className="lede">
        CoinMarketCap gives each venue&apos;s current funding rate but no history, so we record every perpetual on ten major venues each hour. Everything below is recomputed
        from that archive by <code>npm run findings</code>; the inputs and results are in <a href={`${REPO}/data/findings/findings.json`}>data/findings/findings.json</a>.
      </p>
      <p className="small muted">
        Archive: {f.inputs.archive.snapshots} hourly snapshots, {utc(f.inputs.archive.first_run)} → {utc(f.inputs.archive.latest_run)}. Computed {utc(f.generated_at)}.
      </p>

      {h && h.cheapest && h.priciest && (
        <section className="verdict">
          {headlineQuote(f) && <div className="big">{headlineQuote(f)}</div>}
          <div className={headlineQuote(f) ? "" : "big"}>
            Holding the same {usd(h.sizeUsd, 0)} {label(h.coin)} {h.side} for {dur(h.days)} cost <b>{usd(h.priciest.total)}</b> on {h.priciest.name} and <b>{usd(h.cheapest.total)}</b> on{" "}
            {h.cheapest.name}: <b>{usd(h.gap)}</b> more.
          </div>
          <p>
            Both liquid ({h.priciest.name}: open interest {compactUsd(h.priciest.meanOiUsd)}, 24h volume {compactUsd(h.priciest.meanVolUsd)}; {h.cheapest.name}: {compactUsd(h.cheapest.meanOiUsd)},{" "}
            {compactUsd(h.cheapest.meanVolUsd)}). Of the gap, {usd(h.gapFunding)} is funding charged at {h.priciest.settlements} real settlements and {usd(h.gapFees)} is fees. Window{" "}
            {utc(h.from)} → {utc(h.to)}. Every settlement: <a href={`${REPO}/data/findings/headline-settlements.json`}>headline-settlements.json</a>.{" "}
            <Link href={`/?coin=${label(h.coin)}&side=${h.side}&size=${h.sizeUsd}&days=7`}>Today&apos;s bill for this position →</Link>
          </p>
        </section>
      )}

      <h2>1. Same position, different bill</h2>
      <p className="small">
        {usd(f.inputs.size_usd, 0)} position held over the archive&apos;s gap-free stretch ({utc(win.from)} → {utc(win.to)}), on every liquid venue. Total = funding actually due at each settlement +
        taker fee to open and close.
      </p>
      <div className="scroll">
        <table className="plain">
          <thead>
            <tr>
              <th>Position</th>
              <th>Venues</th>
              <th>Cheapest</th>
              <th className="num">Total</th>
              <th>Most expensive</th>
              <th className="num">Total</th>
              <th className="num">Gap</th>
              <th className="num">of which funding</th>
            </tr>
          </thead>
          <tbody>
            {holding.map((g) => (
              <tr key={g.coin + g.side}>
                <td>
                  <Link href={`/?coin=${label(g.coin)}&side=${g.side}&size=${g.sizeUsd}&days=7`}>
                    {label(g.coin)} {g.side}
                  </Link>
                </td>
                <td>{g.venues.length}</td>
                <td>{g.cheapest?.name ?? "—"}</td>
                <td className={`num ${(g.cheapest?.total ?? 0) < 0 ? "good" : ""}`}>{usd(g.cheapest?.total)}</td>
                <td>{g.priciest?.name ?? "—"}</td>
                <td className="num">{usd(g.priciest?.total)}</td>
                <td className="num">
                  <b>{usd(g.gap)}</b>
                </td>
                <td className="num">{usd(g.gapFunding)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details className="small">
        <summary>Every venue in each comparison</summary>
        {holding.map((g) => (
          <div key={g.coin + g.side} style={{ marginTop: 8 }}>
            <b>
              {label(g.coin)} {g.side}
            </b>
            :{" "}
            {g.venues
              .slice()
              .sort((a, b) => a.total - b.total)
              .map((v) => `${v.name} ${usd(v.total)} (${v.pair}, ${v.intervalH}h, ${v.settlements}/${v.expected} settlements)`)
              .join(" · ")}
            . Skipped: {Object.entries(g.skipped).map(([k, v]) => `${k.replace(/_/g, " ")} ${v.count}${v.venues ? ` (${v.venues.join(", ")})` : ""}`).join("; ") || "none"}.
          </div>
        ))}
      </details>

      <h2>2. How far apart liquid venues are</h2>
      {sp.hours >= (sp.min_hours ?? 24) && sp.coins_compared > 0 ? (
        <>
          <p>
            On <b>{sp.over_threshold}</b> of <b>{sp.coins_compared}</b> coins listed on at least two liquid venues, the cheapest and most expensive venue differed by more than{" "}
            {f.inputs.spread_threshold_pct_a_year}% a year in funding for a long (median spread {pctA(sp.median_spread_pct)} a year, over {sp.hours.toFixed(0)} hours).
          </p>
          <div className="scroll">
            <table className="plain">
              <thead>
                <tr>
                  <th>Coin</th>
                  <th>Venues</th>
                  <th>Cheapest</th>
                  <th className="num">% a year</th>
                  <th>Most expensive</th>
                  <th className="num">% a year</th>
                  <th className="num">Spread</th>
                </tr>
              </thead>
              <tbody>
                {(sp.top as Spread[]).slice(0, 15).map((r) => (
                  <tr key={r.coin}>
                    <td>{label(r.coin)}</td>
                    <td>{r.venues}</td>
                    <td>{r.low.name}</td>
                    <td className="num">{pctA(r.low.annualPct)}</td>
                    <td>{r.high.name}</td>
                    <td className="num">{pctA(r.high.annualPct)}</td>
                    <td className="num">
                      <b>{pctA(r.spreadPct)}</b>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <div className="alert info">
          Collecting since {utc(sp.since ?? f.inputs.windows.market_spread.from)}: {sp.hours.toFixed(0)} of the {sp.min_hours ?? 24} hours of per-venue readings this comparison needs. It appears here and in the README once there is a full day.
        </div>
      )}

      <h2>3. Does the cheapest venue stay cheapest?</h2>
      <p className="small">Each hour, which liquid venue had the lowest current funding rate (8h-equivalent, fees excluded).</p>
      <div className="scroll">
        <table className="plain">
          <thead>
            <tr>
              <th>Position</th>
              <th className="num">Hours</th>
              <th>Cheapest venue, hours</th>
              <th className="num">Changes</th>
            </tr>
          </thead>
          <tbody>
            {(f.persistence.featured as Persist[]).map((p) => (
              <tr key={p.coin + p.side}>
                <td>
                  {label(p.coin)} {p.side}
                </td>
                <td className="num">{p.hours}</td>
                <td>{p.counts.map((c) => `${c.name} ${c.hours}`).join(", ")}</td>
                <td className="num">{p.changes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {f.persistence.market.coins > 0 && (
        <p className="small">
          Across {f.persistence.market.coins} coins: the usual leader held the top spot {pctA((f.persistence.market.median_top_share ?? 0) * 100, 0)} of hours (median); the cheapest venue changed{" "}
          {f.persistence.market.median_changes} times (median).
        </p>
      )}

      <h2>4. Problems in CMC&apos;s own data</h2>
      <p className="small">Offered as feedback; each item links to the evidence. Snapshot {utc(di.snapshot)}.</p>
      <ul>
        <li>
          <b>
            Fees reported as 0/0 on {di.fees.notReported.length} of {di.fees.total} derivatives exchanges
          </b>
          , including {di.fees.notReported.slice(0, 4).map((x: any) => `${x.name} (${compactUsd(x.oiUsd)} OI)`).join(", ")}. A cost tool cannot tell a free venue from a missing value.
        </li>
        {di.fees.suspectFraction.length > 0 && (
          <li>
            <b>Fees that look like fractions, not percents</b>: {di.fees.suspectFraction.map((x: any) => `${x.name} maker ${x.maker} / taker ${x.taker}`).join(", ")}, about 100× lower than any
            real venue.
          </li>
        )}
        <li>
          <b>
            funding_rate missing on {di.missing_funding.missing} of {di.missing_funding.markets} perpetual markets
          </b>
          : {di.missing_funding.venues.map((v: any) => `${v.slug} ${v.missing}/${v.total}`).join(", ")}.
        </li>
        <li>
          <b>{di.mismapped.length} markets mapped to the wrong coin</b>: same symbol and price as the main coin but another CMC id, e.g.{" "}
          {di.mismapped.slice(0, 3).map((m: any) => `${m.venue} ${m.pair} (${compactUsd(m.oiUsd)} OI) → id ${m.mappedId}, not ${m.expectedId}`).join("; ")}. Those markets drop out of the
          per-coin endpoint.
        </li>
        <li>
          <b>No funding interval</b>: CMC returns a rate but not how often it is charged. From the venues&apos; own APIs, {pctA(di.interval_not_reported.not_8h_share * 100, 0)} of{" "}
          {di.interval_not_reported.contracts.toLocaleString()} contracts are <i>not</i> on 8h ({Object.entries(di.interval_not_reported.mix).map(([k, v]) => `${k}: ${v}`).join(", ")}). Assuming 8h
          misprices a 4h contract by half. <a href={`${REPO}/${di.interval_not_reported.source}`}>intervals</a>
        </li>
        <li>
          <b>Validation against venue APIs</b> (<a href={`${REPO}/${di.validation.file}`}>{di.validation.file}</a>):{" "}
          {di.validation.rows
            .filter((r: any) => r.ratio != null)
            .map((r: any) => `${r.venue} ${r.coin}: CMC/venue = ${r.ratio.toFixed(2)}`)
            .join(", ")}
          . A ratio away from 1 means CMC&apos;s figure differed from the venue&apos;s own at the time of the check (both are moving predicted rates, so small timing gaps are expected).{" "}
          {di.validation.rows.filter((r: any) => r.error).length} rows could not be checked (venue API blocked from our region).
        </li>
      </ul>

      <h2>Method</h2>
      <div className="panel small">
        <ul style={{ margin: 0, paddingLeft: 18 }}>
          {(f.method as string[]).map((m) => (
            <li key={m}>{m}</li>
          ))}
          <li>
            Code: {f.inputs.code.map((c: string) => <a key={c} href={`${REPO}/${c}`}>{c} </a>)}(tested in tests/findings.test.ts). Raw data: <code>data/archive/derivatives/*.jsonl.gz</code>, each
            line with its CMC request receipt. See <Link href="/receipts">receipts</Link>.
          </li>
        </ul>
      </div>
    </>
  );
}
