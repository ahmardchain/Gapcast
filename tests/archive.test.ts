import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  canonicalTs,
  emptySeries,
  isValidPoint,
  lastTimestamp,
  mergePoints,
  missingHours,
  planBatches,
  pointsFromRwaQuotes,
  pointsFromV3Quotes,
  type ArchivePoint,
} from "../lib/archive";

const fixture = (f: string) => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8"));
const base = () => emptySeries("wrapper", 40147, "SOXLx", "/v3/cryptocurrency/quotes/historical");
const pt = (h: number, price = 100 + h): ArchivePoint => [new Date(Date.UTC(2026, 10, 3, h)).toISOString(), price, 1000, 5000];

describe("mergePoints (append-only)", () => {
  it("adds new points sorted", () => {
    const m = mergePoints(base(), [pt(3), pt(1), pt(2)], "run1");
    expect(m.added).toBe(3);
    expect(m.series.points.map((p) => p[0])).toEqual([pt(1)[0], pt(2)[0], pt(3)[0]]);
  });
  it("is idempotent", () => {
    const a = mergePoints(base(), [pt(1), pt(2)], "run1").series;
    const b = mergePoints(a, [pt(1), pt(2)], "run2");
    expect(b.added).toBe(0);
    expect(b.unchanged).toBe(2);
    expect(b.series.points).toEqual(a.points);
  });
  it("never overwrites an existing timestamp; counts a conflict", () => {
    const a = mergePoints(base(), [pt(1, 100)], "run1").series;
    const b = mergePoints(a, [pt(1, 999)], "run2");
    expect(b.conflicts).toBe(1);
    expect(b.series.points[0][1]).toBe(100);
  });
  it("tiny float noise is not a conflict", () => {
    const a = mergePoints(base(), [pt(1, 100)], "run1").series;
    expect(mergePoints(a, [pt(1, 100 + 1e-12)], "run2").conflicts).toBe(0);
  });
  it("appends a fetch log entry", () => {
    const m = mergePoints(base(), [pt(1), pt(5)], "2026-11-30T10:00:00.000Z");
    expect(m.series.fetches).toEqual([{ at: "2026-11-30T10:00:00.000Z", added: 2, conflicts: 0, from: pt(1)[0], to: pt(5)[0] }]);
  });
  it("does not mutate the input series", () => {
    const s = base();
    mergePoints(s, [pt(1)], "r");
    expect(s.points).toHaveLength(0);
    expect(s.fetches).toHaveLength(0);
  });
  it("skips invalid prices", () => {
    const m = mergePoints(base(), [[pt(1)[0], 0, null, null], [pt(2)[0], NaN, null, null], pt(3)], "r");
    expect(m.added).toBe(1);
  });
  it("normalises timestamp formats so duplicates collapse", () => {
    const a = mergePoints(base(), [["2026-11-03T01:00:00Z", 5, null, null]], "r").series;
    const b = mergePoints(a, [["2026-11-03T01:00:00.000Z", 5, null, null]], "r2");
    expect(b.added).toBe(0);
  });
  it("rejects garbage timestamps", () => {
    expect(() => mergePoints(base(), [["not a date", 5, null, null]], "r")).toThrow(/bad timestamp/);
  });
  it("empty incoming batch logs a fetch with null range", () => {
    const m = mergePoints(base(), [], "r");
    expect(m.series.fetches[0]).toMatchObject({ added: 0, from: null, to: null });
  });
});

describe("helpers", () => {
  it("lastTimestamp", () => {
    expect(lastTimestamp(base())).toBeNull();
    expect(lastTimestamp(mergePoints(base(), [pt(2), pt(7)], "r").series)).toBe(pt(7)[0]);
  });
  it("canonicalTs", () => expect(canonicalTs("2026-11-03T01:00:00Z")).toBe("2026-11-03T01:00:00.000Z"));
  it("isValidPoint", () => {
    expect(isValidPoint(pt(1))).toBe(true);
    expect(isValidPoint([pt(1)[0], -1, null, null])).toBe(false);
    expect(isValidPoint([pt(1)[0], Infinity, null, null])).toBe(false);
  });
  it("missingHours finds silent gaps (API skips periods with no data)", () => {
    const s = mergePoints(base(), [pt(1), pt(2), pt(5)], "r").series;
    expect(missingHours(s)).toEqual([pt(3)[0], pt(4)[0]]);
  });
  it("missingHours on tiny series", () => {
    expect(missingHours(base())).toEqual([]);
    expect(missingHours(mergePoints(base(), [pt(1)], "r").series)).toEqual([]);
  });
});

describe("planBatches (10,000-point request limit)", () => {
  it("50 assets x 720 hours -> batches of 13", () => {
    const b = planBatches(Array.from({ length: 50 }, (_, i) => i), 720);
    expect(b.map((x) => x.length)).toEqual([13, 13, 13, 11]);
    for (const x of b) expect(x.length * 720).toBeLessThanOrEqual(10_000);
  });
  it("respects maxIds", () => {
    expect(planBatches(Array.from({ length: 25 }, (_, i) => i), 24, 10_000, 10).map((x) => x.length)).toEqual([10, 10, 5]);
  });
  it("exactly 10,000 fits", () => {
    expect(planBatches([1, 2], 5000)).toEqual([[1, 2]]);
  });
  it("10,001 points splits", () => {
    expect(planBatches([1, 2], 5001)).toEqual([[1], [2]]);
  });
  it("one id over the limit throws (must split the time range)", () => {
    expect(() => planBatches([1], 10_001)).toThrow(/limit/);
  });
  it("rejects zero periods", () => expect(() => planBatches([1], 0)).toThrow());
  it("empty ids -> no batches", () => expect(planBatches([], 100)).toEqual([]));
});

describe("parsers (real fixtures)", () => {
  it("pointsFromV3Quotes parses the saved /v3 response", () => {
    const body = fixture("v3_quotes_historical.json");
    const pts = pointsFromV3Quotes(body.data["40147"].quotes);
    expect(pts).toHaveLength(3);
    expect(pts[0][0]).toBe("2026-10-21T01:00:00.000Z");
    expect(pts[0][1]).toBeCloseTo(104.9455, 3);
    expect(pts[0][2]).toBe(6301162.76);
  });
  it("pointsFromV3Quotes skips quotes without USD", () => {
    expect(pointsFromV3Quotes([{ timestamp: "2026-11-01T00:00:00Z", quote: { EUR: { price: 1 } } }])).toEqual([]);
    expect(pointsFromV3Quotes(undefined as any)).toEqual([]);
  });
  it("pointsFromRwaQuotes keeps USD only and maps fields", () => {
    const pts = pointsFromRwaQuotes([
      { timestamp: "2026-11-17T05:00:00.000Z", convert_symbol: "USD", average_tokenized_price: 157.8, tokenized_volume_24h: 3.2e8, tokenized_market_cap: 3.6e8 },
      { timestamp: "2026-11-17T05:00:00.000Z", convert_symbol: "EUR", average_tokenized_price: 140, tokenized_volume_24h: 1, tokenized_market_cap: 1 },
      { timestamp: "2026-11-17T06:00:00.000Z", convert_symbol: "USD", average_tokenized_price: null },
    ]);
    expect(pts).toEqual([["2026-11-17T05:00:00.000Z", 157.8, 3.2e8, 3.6e8]]);
  });
});
