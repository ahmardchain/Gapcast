import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { END, gapClaim, headlineDollars, headlineQuote, headlineSentence, renderBlock, renderSubmissionBlock, replaceBetween, replaceBlock, START, SUB_END, SUB_START } from "../lib/readmeBlock";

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
});
