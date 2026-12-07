import { loadSnapshots } from "@/lib/archive";
import { callLog, cmcGet } from "@/lib/live";
import { ReceiptLine } from "../components";

export const dynamic = "force-dynamic";
export const metadata = { title: "Receipts — Gapcast" };

export default async function Receipts() {
  const key = await cmcGet("/v1/key/info", {}, 30_000);
  const k = key.r.ok ? key.r.data : null;
  const log = callLog();

  let snaps: ReturnType<typeof loadSnapshots> = [];
  let archiveErr: string | null = null;
  try {
    snaps = loadSnapshots(undefined, { slim: true });
  } catch (e: any) {
    archiveErr = String(e?.message ?? e);
  }
  const archiveCalls = snaps.flatMap((s) => s.receipts.map((r) => ({ ...r, run: s.run })));
  const archiveCredits = archiveCalls.reduce((a, r) => a + (r.receipt?.credit_count ?? 0), 0);
  const archiveFailed = archiveCalls.filter((r) => !r.ok);
  const last = snaps.at(-1);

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
              <div className="v">{snaps.length}</div>
              <div className="k">hourly snapshots</div>
            </div>
            <div className="stat">
              <div className="v">{archiveCalls.length.toLocaleString()}</div>
              <div className="k">CMC calls recorded</div>
            </div>
            <div className="stat">
              <div className="v">{archiveCredits.toLocaleString()}</div>
              <div className="k">credits spent by the archiver</div>
            </div>
            <div className="stat">
              <div className="v">{archiveFailed.length}</div>
              <div className="k">failed calls (kept, not hidden)</div>
            </div>
          </div>
          <p className="small muted">
            Each hour a GitHub Action calls CMC for 20 coins&apos; perp markets, the exchange fee list and liquidations, and appends the trimmed responses with their receipts and SHA-256 hashes to{" "}
            <code>data/archive/derivatives/YYYY-MM-DD.jsonl.gz</code> in the public repo. First snapshot: {snaps[0]?.run ?? "—"}. Latest: {last?.run ?? "—"}.
          </p>
          {last && (
            <details>
              <summary>Requests in the latest snapshot ({last.receipts.length})</summary>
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
                    {last.receipts.map((r, i) => (
                      <tr key={i}>
                        <td className="mono small">{r.receipt.endpoint}</td>
                        <td className="mono small">{new URLSearchParams(r.receipt.params).toString()}</td>
                        <td className="num">{r.receipt.http_status}</td>
                        <td className="num">{r.receipt.credit_count ?? "—"}</td>
                        <td className="mono small dim">{r.sha256.slice(0, 16)}…</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
          {archiveFailed.length > 0 && (
            <details>
              <summary>Failed archive calls ({archiveFailed.length})</summary>
              {archiveFailed.map((r, i) => (
                <div className="receipt" key={i}>
                  {r.run} · {r.receipt.endpoint} · HTTP {r.receipt.http_status} · {r.receipt.error_message ?? ""}
                </div>
              ))}
            </details>
          )}
        </>
      )}
    </>
  );
}
