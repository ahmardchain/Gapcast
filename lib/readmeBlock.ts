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
  rows.push([
    "**Spread across the market**",
    sp.coins_compared > 0
      ? `On **${sp.over_threshold} of ${sp.coins_compared}** coins listed on two or more liquid venues, the cheapest and most expensive venue differed by more than ${f.inputs.spread_threshold_pct_a_year}% a year in funding (median ${sp.median_spread_pct?.toFixed(1)}% a year).`
      : "Collecting: per-venue recording began recently; this fills in as the archive grows.",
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
    `From ${f.inputs.archive.snapshots} hourly snapshots of CoinMarketCap's derivatives data (${day(f.inputs.archive.first_run)} → ${day(f.inputs.archive.latest_run)}). Recompute with \`npm run findings\`.`,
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
  if (sp.coins_compared > 0)
    out.push(
      `- **Spread across the market.** On **${sp.over_threshold} of ${sp.coins_compared}** coins listed on two or more liquid venues, the cheapest and most expensive venue differed by more than ${f.inputs.spread_threshold_pct_a_year}% a year in funding (median ${sp.median_spread_pct?.toFixed(1)}% a year, over ${Math.round(sp.hours)} hours).`,
    );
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
