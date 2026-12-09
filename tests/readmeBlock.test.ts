import { readFileSync } from "node:fs";
import { RANKABLE_VENUES } from "../lib/venues";
import { describe, expect, it } from "vitest";
import { B_END, B_START, END, EX_END, renderBudget, renderBudgetShort, spreadReady, windowNote, EX_START, exampleLeg, gapClaim, renderExample, renderVerdict, V_END, V_START, headlineDollars, headlineQuote, headlineSentence, renderBlock, renderSubmissionBlock, replaceBetween, replaceBlock, START, SUB_END, SUB_START, syncIssueCounts } from "../lib/readmeBlock";

const f = JSON.parse(readFileSync("data/findings/findings.json", "utf8"));

describe("README findings block", () => {
  it("headline sentence uses the headline numbers", () => {
    const s = headlineSentence(f)!;
    expect(s).toContain(f.headline.priciest.name);
    expect(s).toContain(f.headline.cheapest.name);
    expect(s).toContain(`$${f.headline.gap.toFixed(2)}`);
  });
  it("block is a markdown table between the markers", () => {
    const b = renderBlock(f);
    expect(b.startsWith(START) && b.endsWith(END)).toBe(true);
    expect(b).toContain("| Finding | Result | Window | Data |");
    expect(b).toContain(`${f.data_issues.fees.notReported.length} of ${f.data_issues.fees.total}`);
  });
  it("replaces only between the markers", () => {
    expect(replaceBlock(`a\n${START}\nold\n${END}\nb`, "NEW")).toBe("a\nNEW\nb");
    expect(replaceBlock("no markers", "NEW")).toBeNull();
  });
  it("the committed README matches findings.json", () => {
    const readme = readFileSync("README.md", "utf8");
    if (readme.includes(START)) expect(replaceBlock(readme, renderBlock(f))).toBe(readme);
  });
  it("the committed SUBMISSION.md matches findings.json", () => {
    const sub = readFileSync("SUBMISSION.md", "utf8");
    expect(sub).toContain(SUB_START);
    expect(replaceBetween(sub, renderSubmissionBlock(f), SUB_START, SUB_END)).toBe(sub);
  });
  it("headline quote leads with the strongest true claim", () => {
    const base = { coin: "BTC", side: "short", sizeUsd: 1000, days: 43 / 24, gap: 1.92 };
    const fr = { signs: "both_charged", ratio: 8.38, fundingGapAnnualPct: 22.8, settlements: { priciest: 6, cheapest: 6 }, leverage: 10, marginSharePct: 1.92 };
    const g = { ...base, cheapest: { name: "MEXC", total: 0.26 }, priciest: { name: "HTX", total: 2.18 }, framing: fr };
    expect(headlineQuote({ headline: g })).toBe(
      "Same $1,000 BTC short, same 43 hours: HTX charged 8× what MEXC did, a funding gap worth ~23% a year (annualised from 6 HTX and 6 MEXC settlements).",
    );
    expect(headlineDollars({ headline: g })).toBe("HTX $2.18, MEXC $0.26: $1.92 more on $1,000. At 10× leverage (an example), that gap is 1.9% of the $100 margin.");
    expect(gapClaim({ ...g, framing: { ...fr, ratio: 1.3 } })).toBe("HTX cost $1.92 more than MEXC");
    expect(gapClaim({ ...g, cheapest: { name: "MEXC", total: -0.3 }, framing: { ...fr, signs: "one_paid", ratio: null } })).toBe("MEXC paid you, HTX charged you");
  });
  it("the committed README quotes findings.json", () => {
    const q = headlineQuote(f);
    if (q) expect(readFileSync("README.md", "utf8")).toContain(q);
  });
  it("worked example: exact arithmetic reproduces what the screenshot's page showed", () => {
    const ex = JSON.parse(readFileSync("docs/screenshots/calculator-desktop.json", "utf8"));
    const money = (x: number) => (x < 0 ? "−$" : "$") + Math.abs(x).toFixed(2);
    for (const leg of [ex.cheapest, ex.priciest]) {
      const c = exampleLeg(leg, ex.position);
      expect(money(c.fees)).toBe(leg.shown.fees);
      expect(money(c.funding)).toBe(leg.shown.funding);
      expect(money(c.total)).toBe(leg.shown.total);
    }
    const gap = exampleLeg(ex.priciest, ex.position).total - exampleLeg(ex.cheapest, ex.position).total;
    expect(ex.verdict).toContain(`$${gap.toFixed(2)} more`);
    expect(ex.verdict).toContain(ex.priciest.name);
    expect(ex.verdict).toContain(ex.cheapest.name);
  });
  it("the committed README worked example matches calculator-desktop.json", () => {
    const ex = JSON.parse(readFileSync("docs/screenshots/calculator-desktop.json", "utf8"));
    const readme = readFileSync("README.md", "utf8");
    expect(replaceBetween(readme, renderExample(ex), EX_START, EX_END)).toBe(readme);
  });
  it("the README intro states the real number of rankable venues", () => {
    expect(readFileSync("README.md", "utf8")).toContain(`up to ${RANKABLE_VENUES.length} ranked cheapest first`);
  });
  it("the README quotes the screenshot's real verdict line, and no placeholders", () => {
    const ex = JSON.parse(readFileSync("docs/screenshots/calculator-desktop.json", "utf8"));
    const readme = readFileSync("README.md", "utf8");
    expect(readme).toContain(V_START);
    expect(replaceBetween(readme, renderVerdict(ex), V_START, V_END)).toBe(readme);
    expect(readme).not.toContain("$X");
    expect(readme).not.toMatch(/\bTODO\b/);
  });
  it("budget line comes from the latest run's receipts and the credit check", () => {
    const b = renderBudget(f);
    expect(b).toContain(`**${f.inputs.archive.credits_per_run.total} credits**`);
    const readme = readFileSync("README.md", "utf8");
    expect(replaceBetween(readme, b, B_START, B_END)).toBe(readme);
    // the endpoint table's free rows agree with the committed check
    const cc = f.inputs.credit_check;
    expect(readme).toMatch(new RegExp(`\\| \`/v1/cryptocurrency/map\` \\|.*\\| ${cc.credits["/v1/cryptocurrency/map"]} \\|`));
    expect(readme).toMatch(new RegExp(`\\| \`/v1/key/info\` \\|.*\\| ${cc.credits["/v1/key/info"]} \\|`));
  });
  it("window note explains a late start", () => {
    const g = { inputs: { windows: { holding_and_persistence: { from: "2026-12-05T07:54:00Z", to: "2026-12-07T02:26:00Z", previous_run: "2026-12-04T23:53:00Z", gap_before_minutes: 481, max_gap_minutes: 70 } } } };
    expect(windowNote(g)).toContain("the run before it (2026-12-04 23:53 UTC) is 8 h 1 min earlier, more than 70 min");
    const g2 = { inputs: { windows: { holding_and_persistence: { ...g.inputs.windows.holding_and_persistence, to: "2026-12-07T02:26:00Z", next_run: "2026-12-07T12:02:00Z", gap_after_minutes: 576 } } } };
    expect(windowNote(g2)).toContain("and the run after it (2026-12-07 12:02 UTC) is 9 h 36 min later");
    expect(windowNote({ inputs: { windows: { holding_and_persistence: { previous_run: null } } } })).toBe("");
  });
  it("SUBMISSION.md budget line matches findings.json", () => {
    const sub = readFileSync("SUBMISSION.md", "utf8");
    expect(sub).toContain(B_START);
    expect(replaceBetween(sub, renderBudgetShort(f), B_START, B_END)).toBe(sub);
  });
  it("spread row is left out under 24 hours and rendered from the data after", () => {
    const at = (hours: number) => ({ ...f, spread: { ...f.spread, hours, min_hours: 24, coins_compared: 40, over_threshold: 31, median_spread_pct: 18.4 } });
    expect(spreadReady(at(1))).toBe(false);
    expect(renderBlock(at(1))).not.toContain("Spread across the market");
    expect(renderSubmissionBlock(at(1))).not.toContain("Spread across the market");
    expect(spreadReady(at(30))).toBe(true);
    expect(renderBlock(at(30))).toContain("On **31 of 40** coins with two or more liquid venues");
    expect(renderBlock(at(30))).toContain(`more than ${f.inputs.spread_threshold_pct_a_year}% a year`);
    expect(renderSubmissionBlock(at(30))).toContain("over 30 hours (median spread 18.4% a year)");
  });
});

describe("syncIssueCounts", () => {
  const f = { data_issues: { fees: { total: 120, notReported: Array(49).fill({}) }, mismapped: Array(7).fill({}) } };
  it("rewrites the counts and leaves other text alone", () => {
    const t = "• 51 of 123 derivatives exchanges report 0/0 fees\n• 8 markets mapped to the wrong coin\n7 markets are mapped to the wrong coin, 43% of contracts";
    expect(syncIssueCounts(t, f)).toBe("• 49 of 120 derivatives exchanges report 0/0 fees\n• 7 markets mapped to the wrong coin\n7 markets are mapped to the wrong coin, 43% of contracts");
  });
  it("X-POST.md matches findings.json", () => {
    const real = JSON.parse(readFileSync("data/findings/findings.json", "utf8"));
    const x = readFileSync("X-POST.md", "utf8");
    expect(syncIssueCounts(x, real)).toBe(x);
  });
});
