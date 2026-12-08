import type { Call } from "@/lib/live";

/** Funding-rate sparkline (normalised to an 8h-equivalent so 1h and 8h venues are comparable). */
export function Sparkline({ points, intervalHours, w = 110, h = 28 }: { points: { t: string; rate: number }[]; intervalHours: number; w?: number; h?: number }) {
  if (points.length < 2) return <span className="dim small">history building</span>;
  const vals = points.map((p) => p.rate * (8 / intervalHours));
  const t0 = Date.parse(points[0].t);
  const t1 = Date.parse(points.at(-1)!.t);
  const lo = Math.min(0, ...vals);
  const hi = Math.max(0, ...vals);
  const span = hi - lo || 1e-9;
  const x = (t: string) => ((Date.parse(t) - t0) / (t1 - t0 || 1)) * (w - 2) + 1;
  const y = (v: number) => h - 2 - ((v - lo) / span) * (h - 4);
  const d = points.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(vals[i]).toFixed(1)}`).join(" ");
  const last = vals.at(-1)!;
  const hours = Math.round((t1 - t0) / 3_600_000);
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`Funding rate over the last ${hours} hours`}>
      <title>{`${points.length} archived readings over ${hours}h (8h-equivalent rate)`}</title>
      <line x1="0" x2={w} y1={y(0)} y2={y(0)} stroke="#3a434d" strokeDasharray="2 3" />
      <path d={d} fill="none" stroke={last > 0 ? "var(--bad)" : "var(--good)"} strokeWidth="1.5" />
    </svg>
  );
}

export function ReceiptLine({ call, label }: { call: Call; label?: string }) {
  const r = call.receipt;
  const ok = r.http_status === 200 && (r.error_code ?? 0) === 0;
  return (
    <div className="receipt" id={`r-${call.id}`}>
      <div>
        {label && <b style={{ fontFamily: "system-ui" }}>{label} · </b>}
        GET <span className="ep">{r.endpoint}</span>
        <span className={`tag ${ok ? "ok" : "fail"}`}>
          HTTP {r.http_status}
          {r.error_code ? ` · error ${r.error_code}` : ""}
        </span>
        {call.cached && <span className="tag">served from 60s cache</span>}
      </div>
      <div className="dim">params {JSON.stringify(r.params)}</div>
      <div className="dim">
        requested {r.requested_at}
        {call.cmcTimestamp ? ` · CMC timestamp ${call.cmcTimestamp}` : ""} · {r.elapsed_ms} ms · credits {r.credit_count ?? "—"}
      </div>
      <div className="dim">response sha256 {call.sha256}</div>
      {r.error_message && <div className="bad">CMC said: {r.error_message}</div>}
      <div>
        <a className="raw" href={`/api/raw/${call.id}`} target="_blank" rel="noreferrer">
          View raw JSON
        </a>
      </div>
    </div>
  );
}
