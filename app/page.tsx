import Link from "next/link";
import { catalog, seriesFor } from "@/lib/derived";
import { buildBill, crowdedSide, type Exclusion, type Side, type VenueCost } from "@/lib/cost";
import { age, compactUsd, holdLabel, pct, usd } from "@/lib/format";
import { longShare } from "@/lib/context";
import { contextInputs, liveInputs, resolveLive, type Coin, type LiveInputs } from "@/lib/live";
import { RANKABLE_VENUES } from "@/lib/venues";
import { Sparkline, ReceiptLine } from "./components";

export const dynamic = "force-dynamic";
export const preferredRegion = "iad1";

type SP = Promise<Record<string, string | string[] | undefined>>;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
function num(v: string | undefined, def: number, lo: number, hi: number) {
  const n = Number(v);
  return Number.isFinite(n) && v !== "" && v != null ? Math.min(hi, Math.max(lo, n)) : def;
}

const WHY: Record<Exclusion, string> = {
  no_funding_rate: "CMC has no funding rate for this market",
  interval_unknown: "funding interval unknown (CMC doesn't report it, and we can't read it from this venue for this contract)",
  fee_not_reported: "fee not reported (CMC shows 0% / 0%) — enter your fee above to include it",
  fee_suspect: "fee looks wrong (e.g. 0.0004 — probably a fraction, not a percent)",
  fee_missing: "no fee data",
  cmc_outlier: "CMC flagged this market as an outlier",
  no_open_interest: "no open interest reported",
  stale: "data is stale",
};

export default async function Page({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const q = (one(sp.coin) ?? "SOL").slice(0, 60);
  const side: Side = one(sp.side) === "short" ? "short" : "long";
  const size = num(one(sp.size), 1000, 10, 100_000_000);
  const hold = one(sp.hours) ? num(one(sp.hours), 168, 1, 2160) : num(one(sp.days), 7, 1 / 24, 90) * 24;
  const holdHours = Math.round(hold);
  const feeRaw = one(sp.fee);
  const fee = feeRaw != null && feeRaw !== "" && Number.isFinite(Number(feeRaw)) ? Math.min(1, Math.max(0, Number(feeRaw))) : null;

  const res = await resolveLive(q);
  const coin = res.coin;
  const live: LiveInputs | null = coin ? await liveInputs(coin) : null;
  const now = new Date();
  const bill = buildBill(live?.markets ?? [], coin?.symbol ?? "", { side, sizeUsd: size, holdHours, takerPctOverride: fee }, { now, staleMinutes: 60 });

  const cat = catalog();
  const suggestions = (cat?.coins ?? []).slice(0, 400);
  const sr = coin ? seriesFor(coin.id) : null;
  const series: Record<string, { t: string; rate: number }[]> = Object.fromEntries(
    Object.entries(sr?.venues ?? {}).map(([ex, v]) => [ex, v.points.map(([t, rate]) => ({ t, rate }))]),
  );
  const since = (t: string) => `${t.slice(0, 16).replace("T", " ")} UTC`;
  const historyNote = !cat
    ? "Funding history unavailable: the archive summary wasn't built for this deploy"
    : sr
      ? `Funding history for ${coin!.label} since ${since(sr.first_seen)} (our hourly archive; CMC has no funding history)`
      : `No archived funding history for ${coin?.label ?? q} yet: we record every perp on the ranked venues each hour, and this coin isn't among them`;

  if (!coin || !live) return <NoCoin q={q} res={res} side={side} size={size} holdHours={holdHours} fee={fee} suggestions={suggestions} />;
  const ctx = await contextInputs(coin, bill.ranked.map((c) => c.market.exchangeSlug));
  const liq = live.liq;
  const mkt = ctx.marketLiq;
  const mktLong24 = mkt ? longShare(mkt.long24h, mkt.short24h) : null;
  const crowd = liq ? crowdedSide({ long: liq.long24h, short: liq.short24h }, "24h", coin.label) : null;
  const crowd1h = liq ? crowdedSide({ long: liq.long1h, short: liq.short1h }, "1h", coin.label) : null;
  const fundingVsFees = bill.ranked.filter((c) => Math.abs(c.funding!) > c.fees!).length;

  const pairsId = live.calls.pairs.id;
  const exId = live.calls.exchanges.id;
  const rowLink = (c: VenueCost) => `#r-${pairsId}`;
  const totalWords = (x: number) => (x < 0 ? <span className="good">{usd(-x)} paid to you</span> : <span>{usd(x)}</span>);

  return (
    <>
      <h1>What your perp really costs to hold — on every major exchange, before you open it.</h1>
      <p className="lede">
        Entry and exit fees plus funding over your hold time, on every major exchange CoinMarketCap lists for this perp: up to {RANKABLE_VENUES.length} ranked cheapest first, every other venue shown with the reason it isn&apos;t ranked.
      </p>
      <TryLine onExample={coin.label === "SOL" && side === "long" && size === 1000 && holdHours === 168 && fee == null} />

      <div className="leadstack">
      <div className="coinbar">
        {ctx.logo && <img src={ctx.logo} alt="" width={28} height={28} />}
        <b>{coin.name}</b> <span className="dim">{coin.label}</span>
        {ctx.spot && (
          <a className="r" href={`#r-${ctx.calls.spot.id}`}>
            {usd(ctx.spot.price, ctx.spot.price < 1 ? 4 : 2)}
          </a>
        )}
        {ctx.spot?.change24hPct != null && <span className={ctx.spot.change24hPct < 0 ? "bad" : "good"}>{ctx.spot.change24hPct >= 0 ? "+" : ""}{ctx.spot.change24hPct.toFixed(2)}% 24h</span>}
        <span className="dim small">CMC id {coin.id}</span>
      </div>

      {[...live.errors, ...ctx.errors].map((e) => (
        <div className="alert err" key={e.what}>
          CoinMarketCap request for {e.what} failed: HTTP {e.call.receipt.http_status}
          {e.call.receipt.error_code ? `, error ${e.call.receipt.error_code}` : ""}
          {e.call.receipt.error_message ? ` — “${e.call.receipt.error_message}”` : ""}. No numbers are shown in its place. <a href={`#r-${e.call.id}`}>See the receipt</a>.
        </div>
      ))}

      {bill.cheapest && bill.priciest && bill.ranked.length > 1 ? (
        <section className="verdict" id="verdict">
          <div className="big">
            {usd(size, 0)} {coin.label} {side}, {holdLabel(holdHours)}: holding it on <b>{bill.priciest.market.exchangeName}</b> costs <b>{usd(bill.spread)}</b> more than on{" "}
            <b>{bill.cheapest.market.exchangeName}</b>.
          </div>
          <p>
            Cheapest: {bill.cheapest.market.exchangeName} at {totalWords(bill.cheapest.total!)}. Most expensive: {bill.priciest.market.exchangeName} at {totalWords(bill.priciest.total!)}. Across{" "}
            {bill.ranked.length} liquid venues, if today&apos;s funding rates hold.
          </p>
        </section>
      ) : (
        !live.errors.length &&
        (live.allPairs === 0 ? (
          <div className="alert info" id="verdict">
            CoinMarketCap lists no perpetual futures for {coin.name} ({coin.symbol}), so there is no holding cost to compare. <a href={`#r-${live.calls.pairs.id}`}>See the request</a>.
          </div>
        ) : (
          <div className="alert info" id="verdict">Not enough venues with complete data to rank {coin.label} right now. Venues and the reason each is left out are listed below.</div>
        ))
      )}

      {crowd && crowd.side && (
        <div className={`alert ${crowd.side === side ? "warn" : "info"}`}>
          {crowd.side === side ? <b>Crowded side: </b> : null}
          {crowd.sentence} {crowd1h && crowd1h.totalUsd > 0
            ? `${crowd1h.side && crowd1h.side !== crowd.side ? "The last hour went the other way" : "Last hour"}: ${crowd1h.sentence.replace(/^[^:]+: /, "")}`
            : ""}{" "}
          {crowd.side === side ? `You're opening a ${side} into that.` : ""} <a href={`#r-${live.calls.liq.id}`} className="r">source</a>
          {mktLong24 != null && (
            <>
              {" "}
              Market-wide, {(mktLong24 * 100).toFixed(0)}% of the last 24h&apos;s {compactUsd(mkt!.long24h + mkt!.short24h)} of liquidations were longs
              {crowd.longShare != null && Math.abs(mktLong24 - crowd.longShare) < 0.1 ? ", so this is the whole market, not just " + coin.label : ""}.{" "}
              <a href={`#r-${ctx.calls.marketLiq.id}`} className="r">
                source
              </a>
            </>
          )}
        </div>
      )}

      <form className="calc panel" method="get">
        <label>
          Coin
          <CoinInput value={coin.label} suggestions={suggestions} />
        </label>
        <div>
          <div className="small muted" style={{ fontSize: 12, textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 6 }}>Side</div>
          <div className="seg">
            <label>
              <input type="radio" name="side" value="long" defaultChecked={side === "long"} />
              <span>Long</span>
            </label>
            <label>
              <input type="radio" name="side" value="short" defaultChecked={side === "short"} />
              <span>Short</span>
            </label>
          </div>
        </div>
        <label>
          Size (USD)
          <input name="size" type="number" min={10} step="any" defaultValue={size} inputMode="decimal" />
        </label>
        <label>
          Hold (days)
          <input name="days" type="number" min={0.05} max={90} step="any" defaultValue={+(holdHours / 24).toFixed(2)} inputMode="decimal" />
        </label>
        <label>
          Your taker fee %
          <input name="fee" type="number" min={0} max={1} step="any" placeholder="CMC base rate" defaultValue={fee ?? ""} inputMode="decimal" />
        </label>
        <button className="go wide" type="submit">
          Show the bill
        </button>
        <QuickCoins current={coin.label} side={side} size={size} holdHours={holdHours} fee={fee} count={cat?.coins.length ?? null} />
        <p className="hint">Leave the fee empty to use each exchange&apos;s base taker fee as reported to CMC. If you pay a VIP or discounted rate, enter it — it then applies to every venue. Each venue links to its own fee schedule.</p>
      </form>
      </div>

      <p className="small muted">
        Over several days, funding usually costs far more than fees.
        {bill.ranked.length > 0 && ` For this position, funding outweighs fees on ${fundingVsFees} of ${bill.ranked.length} venues.`} A negative total means funding pays you more than the fees cost.
      </p>

      <h2>Ranked: liquid venues, cheapest first</h2>
      <div className="venues">
        <div className="vrow head">
          <div>#</div>
          <div>Venue</div>
          <div style={{ textAlign: "right" }}>Funding rate</div>
          <div style={{ textAlign: "right" }}>Fees</div>
          <div style={{ textAlign: "right" }}>Funding</div>
          <div style={{ textAlign: "right" }}>Total</div>
          <div>72h funding</div>
        </div>
        {bill.ranked.map((c, i) => (
          <div key={c.market.exchangeSlug} className={`vrow ${i === 0 ? "best" : i === bill.ranked.length - 1 ? "worst" : ""}`}>
            <div className="rank">{i + 1}</div>
            <div className="name">
              {ctx.venues[c.market.exchangeSlug]?.logo && <img className="vlogo" src={ctx.venues[c.market.exchangeSlug].logo!} alt="" width={18} height={18} />}
              {c.market.exchangeName}
              <small>
                {c.market.pair} · OI {compactUsd(c.market.oiUsd)} · {age(c.ageMinutes)}
                {ctx.venues[c.market.exchangeSlug]?.feeUrl && (
                  <>
                    {" · "}
                    <a href={ctx.venues[c.market.exchangeSlug].feeUrl!} target="_blank" rel="noreferrer nofollow">
                      fee schedule
                    </a>
                  </>
                )}
              </small>
            </div>
            <div className="num">
              <span className="lbl">rate</span>
              <a className="r" href={rowLink(c)}>
                {pct(c.market.fundingRate)}
              </a>{" "}
              <span className="dim">/ {c.intervalHours}h</span>
            </div>
            <div className="num">
              <span className="lbl">fees</span>
              <a className="r" href={`#r-${exId}`} title={`taker ${c.takerUsed}% × 2${fee != null ? " (your fee)" : " (CMC base rate)"}`}>
                {usd(c.fees)}
              </a>
            </div>
            <div className="num">
              <span className="lbl">funding</span>
              <span className={c.funding! < 0 ? "good" : ""}>{usd(c.funding)}</span>
            </div>
            <div className="num total">
              <span className="lbl">total</span>
              <span className={c.total! < 0 ? "good" : ""}>{usd(c.total)}</span>
            </div>
            <div className="spark">
              <Sparkline points={series[c.market.exchangeSlug] ?? []} intervalHours={c.intervalHours!} />
            </div>
          </div>
        ))}
        {!bill.ranked.length && <div className="dim small">No venue has complete data for {coin.label} right now.</div>}
      </div>
      <p className="small dim">
        Ranked = top 15 venues by open interest (at least $1M) that have a funding rate, a known funding interval and a reported fee. Rate shown is per funding interval as the venue reports it; the
        sparkline is that rate scaled to 8h so venues are comparable. {historyNote}.
      </p>

      {bill.thin.length > 0 && (
        <details>
          <summary>More venues, thin liquidity ({bill.thin.length})</summary>
          <div className="scroll">
            <table className="plain">
              <thead>
                <tr>
                  <th>Venue</th>
                  <th className="num">OI</th>
                  <th className="num">Rate</th>
                  <th className="num">Total</th>
                </tr>
              </thead>
              <tbody>
                {[...bill.thin].sort((a, b) => a.total! - b.total!).map((c) => (
                  <tr key={c.market.exchangeSlug}>
                    <td>
                      {c.market.exchangeName} <span className="dim">{c.market.pair}</span>
                    </td>
                    <td className="num">{compactUsd(c.market.oiUsd)}</td>
                    <td className="num">
                      {pct(c.market.fundingRate)} / {c.intervalHours}h
                    </td>
                    <td className="num">{usd(c.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}

      {bill.unranked.length > 0 && (
        <details>
          <summary>Not ranked — missing or doubtful data ({bill.unranked.length} venues)</summary>
          <p className="small muted">These venues list a {coin.label} perp on CMC, but something needed for an honest total is missing. We show what is known and don&apos;t guess the rest.</p>
          <div className="scroll">
            <table className="plain">
              <thead>
                <tr>
                  <th>Venue</th>
                  <th className="num">OI</th>
                  <th className="num">Rate (raw)</th>
                  <th className="num">Fees</th>
                  <th>Why not ranked</th>
                </tr>
              </thead>
              <tbody>
                {[...bill.unranked]
                  .sort((a, b) => (b.market.oiUsd ?? 0) - (a.market.oiUsd ?? 0))
                  .map((c) => (
                    <tr key={c.market.exchangeSlug}>
                      <td>
                        {c.market.exchangeName} <span className="dim">{c.market.pair}</span>
                      </td>
                      <td className="num">{compactUsd(c.market.oiUsd)}</td>
                      <td className="num">{pct(c.market.fundingRate)}</td>
                      <td className="num">
                        {c.feeStatus === "not_reported" || c.feeStatus === "suspect_fraction" ? (
                          <span title="as reported to CMC">
                            {c.market.makerPct}% / {c.market.takerPct}%
                          </span>
                        ) : (
                          usd(c.fees)
                        )}
                      </td>
                      <td className="small">{c.exclusions.map((e) => (e === "stale" ? `data is ${age(c.ageMinutes)}` : WHY[e])).join("; ")}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </details>
      )}

      <h2>How this is computed</h2>
      <div className="panel small">
        <p style={{ marginTop: 0 }}>
          <b>Fees</b> = size × taker fee × 2 (open and close as taker). <b>Funding</b> = size × funding rate × (hold hours ÷ funding interval). Longs pay when the rate is positive, shorts pay when
          it&apos;s negative, and the other side receives it. <b>Total</b> = fees + funding.
        </p>
        <p>
          <b>Caveat:</b> funding is shown <i>if the current rate holds</i> for your whole hold time. It won&apos;t exactly — rates move every interval. The sparklines and the{" "}
          <Link href="/findings">findings page</Link> show how much they moved in our own hourly archive. Price moves, slippage, spread and borrowing are not included.
        </p>
        <p style={{ marginBottom: 0 }}>
          CMC reports each venue&apos;s raw per-interval rate but not the interval, and the interval differs by contract (about 40% of perps settle every 4h, not 8h). We read each contract&apos;s
          interval from the venue&apos;s own API (OKX, Gate, MEXC, KuCoin, Bitget, BingX, HTX; Hyperliquid is always hourly). Binance and Bybit block our servers, so we assume their 8h default only when
          every other venue that lists the coin settles it every 8h. Anything else is listed but not ranked.
        </p>
      </div>

      <h2>Receipts for this page</h2>
      <div className="panel">
        <ReceiptLine call={live.calls.pairs} label="Perp markets + funding rates" />
        <ReceiptLine call={live.calls.exchanges} label="Exchange fees + open interest" />
        <ReceiptLine call={live.calls.liq} label="Liquidations" />
        <ReceiptLine call={ctx.calls.marketLiq} label="Market-wide liquidations" />
        <ReceiptLine call={ctx.calls.spot} label="Spot price" />
        <ReceiptLine call={ctx.calls.logo} label="Coin info (logo)" />
        {ctx.calls.venues && <ReceiptLine call={ctx.calls.venues} label="Exchange info (logos, fee-schedule links)" />}
        {res.calls.map((c) => (
          <ReceiptLine key={c.id} call={c} label="Coin lookup (0 credits)" />
        ))}
        <p className="small dim" style={{ marginBottom: 0 }}>
          Each request is made server-side with our CMC key. The same figures are reused for 60 seconds. The hash is SHA-256 of the JSON response, and View raw JSON opens that response. All calls: <Link href="/receipts">/receipts</Link>.
        </p>
      </div>
    </>
  );
}

function TryLine({ onExample }: { onExample: boolean }) {
  return (
    <p className="try">
      <b>Try it in 60 seconds.</b>{" "}
      {onExample ? (
        <>
          This page is a $1,000 SOL long held for 7 days. <a href="#verdict">Read the verdict</a>, then the venues ranked cheapest first.
        </>
      ) : (
        <>
          <a href="/?coin=SOL&side=long&size=1000&days=7">Open a $1,000 SOL long held for 7 days</a>, or set the coin, side, size and hold and press Show the bill.
        </>
      )}
    </p>
  );
}

const QUICK = ["BTC", "ETH", "SOL", "XRP", "DOGE", "BNB", "HYPE", "SUI", "WIF", "ENA", "PEPE", "TON", "LINK", "AVAX", "ADA", "LTC"];

/** One-click coins: the input's suggestion list only shows matches for what is already typed. */
function QuickCoins(p: { current: string; side: Side; size: number; holdHours: number; fee: number | null; count: number | null }) {
  const href = (c: string) => {
    const q = new URLSearchParams({ coin: c, side: p.side, size: String(p.size), days: String(+(p.holdHours / 24).toFixed(2)) });
    if (p.fee != null) q.set("fee", String(p.fee));
    return `/?${q}`;
  };
  return (
    <div className="quick">
      <span className="dim">Popular:</span>
      {QUICK.map((c) => (
        <a key={c} href={href(c)} className={c === p.current ? "on" : ""}>
          {c}
        </a>
      ))}
      <span className="dim">or type any coin{p.count ? ` (${p.count.toLocaleString("en-US")} with perps on the ranked venues, plus anything else on CMC)` : ""}: ticker or name.</span>
    </div>
  );
}

function CoinInput({ value, suggestions }: { value: string; suggestions: { id: number; symbol: string }[] }) {
  return (
    <>
      <input name="coin" defaultValue={value} list="coins" autoComplete="off" spellCheck={false} placeholder="Type any coin: SOL, wif, ethena…" />
      <datalist id="coins">
        {[...new Set(suggestions.map((c) => (c.symbol === "GRAM" ? "TON" : c.symbol)))].map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
    </>
  );
}

function NoCoin(p: { q: string; res: Awaited<ReturnType<typeof resolveLive>>; side: Side; size: number; holdHours: number; fee: number | null; suggestions: { id: number; symbol: string }[] }) {
  return (
    <>
      <h1>What your perp really costs to hold — on every major exchange, before you open it.</h1>
      <TryLine onExample={false} />
      <form className="calc panel" method="get">
        <label>
          Coin
          <CoinInput value={p.q} suggestions={p.suggestions} />
        </label>
        <input type="hidden" name="side" value={p.side} />
        <input type="hidden" name="size" value={p.size} />
        <input type="hidden" name="days" value={+(p.holdHours / 24).toFixed(2)} />
        {p.fee != null && <input type="hidden" name="fee" value={p.fee} />}
        <button className="go wide" type="submit">
          Show the bill
        </button>
      </form>
      <div className={`alert ${p.res.error ? "err" : "info"}`}>
        {p.res.error ?? (
          <>
            We couldn&apos;t find &ldquo;{p.q}&rdquo; on CoinMarketCap. Try a ticker (SOL, WIF, ENA) or a name (dogwifhat, Ethena).
          </>
        )}
      </div>
      {p.res.calls.length > 0 && (
        <div className="panel">
          {p.res.calls.map((c) => (
            <ReceiptLine key={c.id} call={c} label="Coin lookup (0 credits)" />
          ))}
        </div>
      )}
    </>
  );
}
