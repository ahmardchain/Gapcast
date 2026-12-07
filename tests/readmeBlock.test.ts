import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { END, headlineSentence, renderBlock, renderSubmissionBlock, replaceBetween, replaceBlock, START, SUB_END, SUB_START } from "../lib/readmeBlock";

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
});
