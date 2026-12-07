import { archiveStats } from "@/lib/derived";
import { callLog, cmcGet } from "@/lib/live";
import { ReceiptLine } from "../components";

export const dynamic = "force-dynamic";
export const metadata = { title: "Receipts — Gapcast" };

export default async function Receipts() {
  const key = await cmcGet("/v1/key/info", {}, 30_000);
  const k = key.r.ok ? key.r.data : null;
  const log = callLog();

  const st = archiveStats();
  const archiveErr = st ? null : "the archive summary (data/derived/archive-stats.json) wasn't built for this deploy";
  return (
    <>
      <h1>Receipts</h1>
      <p className="lede">Every number on Gapcast comes from a CoinMarketCap API request. Here is each request this server made, what our archive recorded, and how much of the plan we have used.</p>

      <h2>Credit usage (live from /v1/key/info)</h2>
      {k ? (
        <div className="stats">
          <div className="stat">
            <div className="v">{k.usage.current_month.credits_used.toLocaleString()}</div>
            <div className="k">credits used this month</div>
          </div>
          <div className="stat">
            <div className="v">{k.usage.current_month.credits_left.toLocaleString()}</div>
            <div className="k">credits left of {k.plan.credit_limit_monthly.toLocaleString()}</div>
          </div>
          <div className="stat">
            <div className="v">{k.usage.current_day.credits_used.toLocaleString()}</div>
            <div className="k">credits used today</div>
          </div>
          <div className="stat">
            <div className="v">{k.plan.rate_limit_minute}</div>
            <div className="k">requests / minute allowed</div>
          </div>
        </div>
      ) : (
        <div className="alert err">
          /v1/key/info failed: HTTP {key.call.receipt.http_status} {key.call.receipt.error_message ?? ""}. Credit usage can&apos;t be shown.
        </div>
      )}
      <div className="panel" style={{ marginTop: 10 }}>
        <ReceiptLine call={key.call} label="Key info" />
      </div>

      <h2>Calls made by this server ({log.length})</h2>
      <div className="panel">
        {log.length ? log.map((c) => <ReceiptLine key={c.id} call={c} />) : <p className="dim">No calls yet on this server instance.</p>}
        <p className="small dim" style={{ marginBottom: 0 }}>
          Kept in memory for the most recent 200 calls on this server instance; resets on redeploy. &quot;View raw&quot; returns the exact response while it is still cached.
        </p>
      </div>

      <h2>Hourly archive</h2>
      {archiveErr ? (
        <div className="alert err">Archive could not be read: {archiveErr}</div>
      ) : (
        <>
          <div className="stats">
            <div className="stat">
              <div className="v">{st!.snapshots}</div>
              <div className="k">hourly snapshots</div>
            </div>
            <div className="stat">
              <div className="v">{st!.calls.toLocaleString()}</div>
              <div className="k">CMC calls recorded</div>
            </div>
            <div className="stat">
              <div className="v">{st!.credits.toLocaleString()}</div>
              <div className="k">credits spent by the archiver</div>
            </div>
            <div className="stat">
              <div className="v">{st!.failed.length}</div>
              <div className="k">failed calls (kept, not hidden)</div>
            </div>
          </div>
          <p className="small muted">
            Each hour the archiver records every perp on the 10 venues we rank ({st!.markets_latest.toLocaleString()} markets, {st!.coins.toLocaleString()} coins in the latest run) with one paged
            call per venue, plus every venue&apos;s market for 20 major coins, the exchange fee list and liquidations. Trimmed responses go, with their receipts and SHA-256 hashes, into{" "}
            <code>data/archive/derivatives/YYYY-MM-DD.jsonl.gz</code> in the public repo. Latest run: {st!.latest_credits} credits. First snapshot: {st!.first_run ?? "—"}. Latest: {st!.latest_run ?? "—"}.
          </p>
          <details>
            <summary>Requests in the latest snapshot ({st!.latest_receipts.length})</summary>
            <div className="scroll">
              <table className="plain">
                <thead>
                  <tr>
                    <th>Endpoint</th>
                    <th>Params</th>
                    <th className="num">HTTP</th>
                    <th className="num">Credits</th>
                    <th>Response SHA-256</th>
                  </tr>
                </thead>
                <tbody>
                  {st!.latest_receipts.map((r, i) => (
                    <tr key={i}>
                      <td className="mono small">{r.endpoint}</td>
                      <td className="mono small">{new URLSearchParams(r.params).toString()}</td>
                      <td className="num">{r.http}</td>
                      <td className="num">{r.credits ?? "—"}</td>
                      <td className="mono small dim">{r.sha256.slice(0, 16)}…</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
          {st!.failed.length > 0 && (
            <details>
              <summary>Failed archive calls ({st!.failed.length})</summary>
              {st!.failed.map((r, i) => (
                <div className="receipt" key={i}>
                  {r.run} · {r.endpoint} · HTTP {r.http} · {r.message ?? ""}
                </div>
              ))}
            </details>
          )}
        </>
      )}
    </>
  );
}
