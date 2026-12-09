/**
 * The README's "What it found" block, rendered from data/findings/findings.json so the README
 * and /findings can never disagree. scripts/findings.ts replaces the text between the markers.
 */
export const START = "<!-- findings:start -->";
export const END = "<!-- findings:end -->";

const REPO = "https://github.com/ahmardchain/Gapcast/blob/main";
const LABEL: Record<string, string> = { GRAM: "TON" };
const usd = (x: number) => (x < 0 ? "−$" : "$") + Math.abs(x).toFixed(2);
const day = (s: string) => s.slice(0, 16).replace("T", " ") + " UTC";
const dur = (days: number) => (days >= 2 ? `${days.toFixed(1)} days` : `${Math.round(days * 24)} hours`);

export function headlineSentence(f: any): string | null {
  const h = f.headline;
  if (!h?.cheapest || !h?.priciest || h.gap == null) return null;
  return `Holding the same $${h.sizeUsd.toLocaleString("en-US")} ${LABEL[h.coin] ?? h.coin} ${h.side} for ${dur(h.days)} cost ${usd(h.gap)} more on ${h.priciest.name} (${usd(h.priciest.total)}) than on ${h.cheapest.name} (${usd(h.cheapest.total)}).`;
}

const times = (r: number) => (r >= 3 ? `${Math.round(r)}×` : `${r.toFixed(1)}×`);
const pctTxt = (x: number) => (x < 0 ? "−" : "") + (Math.abs(x) >= 10 ? `${Math.round(Math.abs(x))}%` : `${Math.abs(x).toFixed(1)}%`);

/** One reading of a gap, strongest true claim first: "HTX charged 8× what MEXC did" or "MEXC paid you, HTX charged you". */
export function gapClaim(g: any): string | null {
  const fr = g?.framing;
  if (!fr || !g.cheapest || !g.priciest) return null;
  const ch = g.cheapest.name, pr = g.priciest.name;
  if (fr.signs === "both_charged" && fr.ratio != null && fr.ratio >= 2) return `${pr} charged ${times(fr.ratio)} what ${ch} did`;
  if (fr.signs === "one_paid") return `${ch} paid you, ${pr} charged you`;
  if (fr.signs === "both_paid") return `both paid you, ${ch} ${usd(-g.cheapest.total)} and ${pr} ${usd(-g.priciest.total)}`;
  return `${pr} cost ${usd(g.gap)} more than ${ch}`;
}

/** The headline quote: same position, same window, the strongest true claim, the funding gap as a yearly rate. */
export function headlineQuote(f: any): string | null {
  const h = f.headline;
  const claim = gapClaim(h);
  if (!claim) return null;
  const fr = h.framing;
  const annual =
    fr.fundingGapAnnualPct > 0
      ? `, a funding gap worth ~${pctTxt(fr.fundingGapAnnualPct)} a year (annualised from ${fr.settlements.priciest} ${h.priciest.name} and ${fr.settlements.cheapest} ${h.cheapest.name} settlements)`
      : "";
  return `Same $${h.sizeUsd.toLocaleString("en-US")} ${LABEL[h.coin] ?? h.coin} ${h.side}, same ${dur(h.days)}: ${claim}${annual}.`;
}

/** The dollar figures that follow the quote, plus the share of margin at the example leverage. */
export function headlineDollars(f: any): string | null {
  const h = f.headline;
  if (!h?.framing) return null;
  const margin = h.sizeUsd / h.framing.leverage;
  return `${h.priciest.name} ${usd(h.priciest.total)}, ${h.cheapest.name} ${usd(h.cheapest.total)}: ${usd(h.gap)} more on $${h.sizeUsd.toLocaleString("en-US")}. At ${h.framing.leverage}× leverage (an example), that gap is ${h.framing.marginSharePct.toFixed(1)}% of the $${margin.toLocaleString("en-US")} margin.`;
}

/** Every coin/side gap with its three readings. */
export function renderGapTable(f: any): string {
  const rows = (f.holding as any[]).filter((g) => g.framing);
  if (!rows.length) return "";
  const lev = rows[0].framing.leverage;
  return [
    `| Position | Cheapest | Most expensive | Gap | Reading | Funding gap, % a year | Gap ÷ margin at ${lev}× |`,
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...rows.map(
      (g) =>
        `| ${LABEL[g.coin] ?? g.coin} ${g.side} | ${g.cheapest.name} ${usd(g.cheapest.total)} | ${g.priciest.name} ${usd(g.priciest.total)} | ${usd(g.gap)} | ${gapClaim(g)} | ${pctTxt(g.framing.fundingGapAnnualPct)} | ${g.framing.marginSharePct.toFixed(1)}% |`,
    ),
  ].join("\n");
}

export function renderBlock(f: any): string {
  const h = f.headline;
  const di = f.data_issues;
  const sp = f.spread;
  const win = f.inputs.windows.holding_and_persistence;
  const data = `[findings.json](${REPO}/data/findings/findings.json)`;
  const rows: string[][] = [];
  const hs = headlineSentence(f);
  if (hs)
    rows.push([
      "**Same position, different bill**",
      `${hs} Both liquid. ${usd(h.gapFunding)} of the gap is funding charged at ${h.priciest.settlements} real settlements, ${usd(h.gapFees)} is fees. BTC, ETH and SOL, long and short, are in the table below.`,
      `${day(win.from)} → ${day(win.to)}`,
      `${data}, [every settlement](${REPO}/data/findings/headline-settlements.json)`,
    ]);
  if (spreadReady(f))
    rows.push([
      "**Spread across the market**",
      spreadSentence(f),
      `${day(f.inputs.windows.market_spread.from)} → ${day(f.inputs.windows.market_spread.to)} (${Math.round(sp.hours)}h)`,
      data,
    ]);
  const pf = (f.persistence.featured as any[]).filter((p) => p.hours > 0);
  if (pf.length) {
    const most = [...pf].sort((a, b) => b.counts[0].hours / b.hours - a.counts[0].hours / a.hours)[0];
    const churn = [...pf].sort((a, b) => b.changes - a.changes)[0];
    rows.push([
      "**Does the cheapest venue stay cheapest?**",
      `Sometimes. ${LABEL[most.coin] ?? most.coin} ${most.side}: ${most.counts[0].name} was cheapest ${most.counts[0].hours} of ${most.hours} hours. ${LABEL[churn.coin] ?? churn.coin} ${churn.side}: the cheapest venue changed ${churn.changes} times in ${churn.hours} hours.${
        f.persistence.market.coins > 0 ? ` Across ${f.persistence.market.coins} coins, the usual leader held ${Math.round(f.persistence.market.median_top_share * 100)}% of hours (median).` : ""
      }`,
      `${day(win.from)} → ${day(win.to)}`,
      data,
    ]);
  }
  rows.push([
    "**Problems in CMC's own data**",
    [
      `${di.fees.notReported.length} of ${di.fees.total} derivatives exchanges report fees as 0/0`,
      di.fees.suspectFraction.length ? `${di.fees.suspectFraction.length} reports fees that look like fractions (${di.fees.suspectFraction.map((x: any) => x.name).join(", ")})` : null,
      `${di.missing_funding.missing} of ${di.missing_funding.markets.toLocaleString("en-US")} perp markets have no funding rate`,
      `${di.mismapped.length} markets mapped to the wrong coin (e.g. ${di.mismapped[0] ? `${di.mismapped[0].venue} ${di.mismapped[0].pair} → id ${di.mismapped[0].mappedId}, not ${di.mismapped[0].expectedId}` : "none"})`,
      `no funding interval, though ${Math.round(di.interval_not_reported.not_8h_share * 100)}% of ${di.interval_not_reported.contracts.toLocaleString("en-US")} contracts are not on 8h`,
    ]
      .filter(Boolean)
      .join("; ") + ".",
    `snapshot ${day(di.snapshot)}`,
    `${data}, [intervals](${REPO}/data/intervals/latest.json), [validation](${REPO}/${di.validation.file})`,
  ]);
  const esc = (s: string) => s.replace(/\|/g, "\\|");
  const q = headlineQuote(f);
  const gt = renderGapTable(f);
  return [
    START,
    q ? `> **${q}**\n>\n> ${headlineDollars(f)}` : hs ? `> **${hs}**` : "",
    "",
    `From ${f.inputs.archive.snapshots} hourly snapshots of CoinMarketCap's derivatives data (${day(f.inputs.archive.first_run)} → ${day(f.inputs.archive.latest_run)}). Recompute with \`npm run findings\`.${windowNote(f)}`,
    "",
    "| Finding | Result | Window | Data |",
    "| --- | --- | --- | --- |",
    ...rows.map((r) => `| ${r.map(esc).join(" | ")} |`),
    ...(gt
      ? [
          "",
          `**Same position, every coin and side** (${day(win.from)} → ${day(win.to)}). Funding gap a year = funding gap ÷ size × 8,760 ÷ hours in the window, annualised from real settlements. ${f.holding.find((g: any) => g.framing)?.framing.leverage}× leverage is an example, not a recommendation.`,
          "",
          gt,
        ]
      : []),
    END,
  ].join("\n");
}

/** Replace the block between the markers; returns null when the markers are missing. */
export function replaceBlock(readme: string, block: string): string | null {
  const a = readme.indexOf(START);
  const b = readme.indexOf(END);
  if (a < 0 || b < a) return null;
  return readme.slice(0, a) + block + readme.slice(b + END.length);
}

export const SUB_START = "<!-- submission-findings:start -->";
export const SUB_END = "<!-- submission-findings:end -->";

/** The BUIDL text's "What it found" bullets, from the same findings.json. */
export function renderSubmissionBlock(f: any): string {
  const h = f.headline;
  const di = f.data_issues;
  const sp = f.spread;
  const out: string[] = [SUB_START];
  const hs = headlineSentence(f);
  const q = headlineQuote(f);
  if (q) out.push(`- **Same position, different bill.** ${q} ${headlineDollars(f)} Both are liquid venues; ${usd(h.gapFunding)} of the gap is funding charged at ${h.priciest.settlements} real settlements.`);
  else if (hs) out.push(`- **Same position, different bill.** ${hs} Both are liquid venues; ${usd(h.gapFunding)} of the gap is funding charged at ${h.priciest.settlements} real settlements.`);
  if (spreadReady(f)) out.push(`- **Spread across the market.** ${spreadSentence(f)}`);
  const pf = (f.persistence.featured as any[]).filter((p) => p.hours > 0);
  if (pf.length) {
    const most = [...pf].sort((a, b) => b.counts[0].hours / b.hours - a.counts[0].hours / a.hours)[0];
    const churn = [...pf].sort((a, b) => b.changes - a.changes)[0];
    out.push(
      `- **Does the cheapest venue stay cheapest?** Sometimes: ${most.counts[0].name} was the cheapest place to hold a ${LABEL[most.coin] ?? most.coin} ${most.side} ${most.counts[0].hours} of ${most.hours} hours, but for a ${LABEL[churn.coin] ?? churn.coin} ${churn.side} the cheapest venue changed ${churn.changes} times.`,
    );
  }
  const mm = di.mismapped[0];
  out.push(
    `- **Problems in CMC's own data, offered as feedback:** ${di.fees.notReported.length} of ${di.fees.total} derivatives exchanges report fees as 0/0; ${di.mismapped.length} markets are mapped to the wrong coin${
      mm ? ` (${mm.venue} ${mm.pair}, about $${Math.round(mm.oiUsd / 1e6)}M open interest, sits under id ${mm.mappedId} instead of ${mm.expectedId})` : ""
    }; ${di.missing_funding.missing} of ${di.missing_funding.markets.toLocaleString("en-US")} perp markets have no funding rate; and CMC doesn't report funding intervals, though ${Math.round(di.interval_not_reported.not_8h_share * 100)}% of contracts aren't on 8 hours.`,
  );
  out.push("", `_Archive: ${f.inputs.archive.snapshots} hourly snapshots, ${day(f.inputs.archive.first_run)} → ${day(f.inputs.archive.latest_run)}._`, SUB_END);
  return out.join("\n");
}

export function replaceBetween(text: string, block: string, start: string, end: string): string | null {
  const a = text.indexOf(start);
  const b = text.indexOf(end);
  if (a < 0 || b < a) return null;
  return text.slice(0, a) + block + text.slice(b + end.length);
}

export const EX_START = "<!-- example:start -->";
export const EX_END = "<!-- example:end -->";

/** Exact cost of one leg of the worked example, from CMC's unrounded inputs (same formula as lib/cost.ts). */
export function exampleLeg(leg: any, pos: { size_usd: number; hold_hours: number; side: string }) {
  const sign = pos.side === "long" ? 1 : -1;
  const fees = pos.size_usd * (leg.taker_fee_pct / 100) * 2;
  const funding = sign * pos.size_usd * leg.funding_rate * (pos.hold_hours / leg.interval_h);
  return { fees, funding, total: fees + funding };
}

const num = (x: number) => (x < 0 ? "−" : "") + Number(Math.abs(x).toFixed(10)).toString();
const money = (x: number) => (x < 0 ? "−$" : "$") + Math.abs(x).toFixed(2);
const r6 = (x: number) => Math.round(x * 1e6) / 1e6;

/** The README "Worked example", rendered from docs/screenshots/calculator-desktop.json (saved with the screenshot). */
export function renderExample(ex: any): string {
  const p = ex.position;
  const size = p.size_usd.toLocaleString("en-US");
  const line = (l: any) => {
    const c = exampleLeg(l, p);
    const paid = p.side === "long" ? (c.funding < 0 ? " (longs are paid)" : " (longs pay)") : c.funding < 0 ? " (shorts are paid)" : " (shorts pay)";
    return (
      `**${l.name}** (${l.pair}): CMC funding_rate ${num(l.funding_rate)} per ${l.interval_h}h (shown as ${num(l.funding_rate * 100)}%), base taker fee ${l.taker_fee_pct}%.  \n` +
      `Fees = ${size} × ${l.taker_fee_pct}% × 2 = **${money(c.fees)}**. ` +
      `Funding = ${size} × ${num(l.funding_rate)} × ${p.hold_hours} ÷ ${l.interval_h} = ${num(r6(c.funding))} ≈ **${money(c.funding)}**${paid}. ` +
      `Total = ${num(r6(c.fees))} + (${num(r6(c.funding))}) = ${num(r6(c.total))} ≈ **${money(c.total)}**${c.total < 0 ? `, i.e. ${money(-c.total)} paid to you` : ""}.`
    );
  };
  const lo = exampleLeg(ex.cheapest, p), hi = exampleLeg(ex.priciest, p);
  const gap = hi.total - lo.total;
  const t = (s: string) => s.slice(0, 19).replace("T", " ") + " UTC";
  return [
    EX_START,
    `**Worked example**: the [calculator screenshot](docs/screenshots/calculator-desktop.png), taken ${t(ex.taken_at)} ($${size} ${p.coin} ${p.side}, ${p.hold_hours / 24} days = ${p.hold_hours} hours; CMC data requested ${t(ex.receipts.pairs.requested_at)}). Inputs and receipts: [docs/screenshots/calculator-desktop.json](docs/screenshots/calculator-desktop.json).`,
    "",
    line(ex.cheapest),
    "",
    line(ex.priciest),
    "",
    `Gap = ${num(r6(hi.total))} − (${num(r6(lo.total))}) = ${num(r6(gap))} ≈ **${money(gap)}**. The page's verdict line: “${ex.verdict}”`,
    EX_END,
  ].join("\n");
}

export const V_START = "<!-- verdict:start -->";
export const V_END = "<!-- verdict:end -->";

/** The verdict line quoted in "Try it", from the same capture as the calculator screenshot. */
export function renderVerdict(ex: any): string {
  return `${V_START}“${ex.verdict}” (when the screenshot was taken, ${String(ex.taken_at).slice(0, 16).replace("T", " ")} UTC)${V_END}`;
}

/** Half a line on why the holding window doesn't cover the whole archive. */
export function windowNote(f: any): string {
  const w = f.inputs.windows.holding_and_persistence;
  const hm = (min: number) => {
    const h = Math.floor(min / 60), m = min % 60;
    return [h ? `${h} h` : "", m ? `${m} min` : ""].filter(Boolean).join(" ");
  };
  const parts: string[] = [];
  if (w.previous_run && w.gap_before_minutes != null) parts.push(`the run before it (${day(w.previous_run)}) is ${hm(w.gap_before_minutes)} earlier`);
  if (w.next_run && w.gap_after_minutes != null) parts.push(`the run after it (${day(w.next_run)}) is ${hm(w.gap_after_minutes)} later`);
  if (!parts.length) return "";
  return ` Holding costs and persistence use ${day(w.from)} → ${day(w.to)}, the archive's longest gap-free hourly stretch: ${parts.join(" and ")}, more than ${w.max_gap_minutes} min, so settlements in between would have no reading.`;
}

export const B_START = "<!-- budget:start -->";
export const B_END = "<!-- budget:end -->";

/** The budget line, from the latest archive run's receipts and the committed credit check. */
const perMonth = (c: any) => {
  const m = c.total * c.runs_per_month;
  return { m, txt: m >= 1000 ? (Math.round(m / 100) * 100).toLocaleString("en-US") : String(Math.round(m)), pct: ((m / c.plan_monthly) * 100).toFixed(1) };
};

/** The BUIDL text's one-line budget, same source as the README's. */
export function renderBudgetShort(f: any): string {
  const c = f.inputs.archive.credits_per_run;
  const pm = perMonth(c);
  return `${B_START}The hourly archive costs ${c.total} credits a run (summed from its receipts), about ${pm.txt} a month: ${pm.pct}% of the ${c.plan_monthly.toLocaleString("en-US")}-credit plan.${B_END}`;
}

export function renderBudget(f: any): string {
  const c = f.inputs.archive.credits_per_run;
  const k = c.by_kind;
  const parts = [
    k.venue_pairs != null ? `${k.venue_pairs} per-venue` : null,
    k.pairs != null ? `${k.pairs} per-coin` : null,
    k.exchanges != null ? `${k.exchanges} fees` : null,
    (k.liq_crypto ?? 0) + (k.liq_exchange ?? 0) ? `${(k.liq_crypto ?? 0) + (k.liq_exchange ?? 0)} liquidations` : null,
  ].filter(Boolean);
  const cc = f.inputs.credit_check;
  const free = cc
    ? ` \`/v1/cryptocurrency/map\` and \`/v1/key/info\` cost ${cc.credits["/v1/cryptocurrency/map"]} and ${cc.credits["/v1/key/info"]} credits by CMC's own \`credit_count\`, and the account's usage didn't move across the check (${cc.usage_before.day} → ${cc.usage_after.day} credits used that day; [${cc.file.split("/").at(-1)}](${cc.file}), \`npm run credit:check\`).`
    : "";
  return `${B_START}**Budget** (${c.plan_monthly.toLocaleString("en-US")} credits a month): the latest hourly archive run (${day(c.run)}) cost **${c.total} credits** by the \`credit_count\` on its receipts (${parts.join(" + ")}), about **${perMonth(c).txt} a month, ${perMonth(c).pct}% of the plan**.${free}${B_END}`;
}

/** The spread finding is shown only once per-venue recording covers at least `min_hours` (24) and two coins compare. */
export function spreadReady(f: any): boolean {
  const sp = f.spread;
  return sp.hours >= (sp.min_hours ?? 24) && sp.coins_compared > 0;
}

export function spreadSentence(f: any): string {
  const sp = f.spread;
  const l = f.inputs.liquid;
  return `On **${sp.over_threshold} of ${sp.coins_compared}** coins with two or more liquid venues (open interest and 24h volume of at least $${l.minOiUsd / 1e6}M each, a verified funding interval, a fee reported as a percent), the cheapest and most expensive venue differed by more than ${f.inputs.spread_threshold_pct_a_year}% a year in funding for a long, over ${Math.round(sp.hours)} hours (median spread ${sp.median_spread_pct?.toFixed(1)}% a year). The ${f.inputs.spread_threshold_pct_a_year}% line was fixed before looking at the data.`;
}

/** Rewrite the data-problem counts in hand-written copy (X post, demo script) from findings.json. */
export function syncIssueCounts(text: string, f: any): string {
  const d = f.data_issues;
  const zero = d.fees.notReported.length;
  return text
    .replace(/\b\d+ of \d+ derivatives exchanges/g, `${zero} of ${d.fees.total} derivatives exchanges`)
    .replace(/\b\d+ markets? (are )?mapped to the wrong coin/g, (_m, are) => `${d.mismapped.length} market${d.mismapped.length === 1 ? "" : "s"} ${are ?? ""}mapped to the wrong coin`);
}
