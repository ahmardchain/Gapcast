import { describe, expect, it } from "vitest";
import { periodAfter, periodsBetween, type OffHoursPeriod } from "../lib/calendar";
import { CONFIG } from "../lib/config";
import {
  splitLike,
  aggregate,
  confidence,
  evaluatePeriod,
  lookupFromPoints,
  rankBySkill,
  scoreBreakdown,
  sign,
  verdictFor,
  type CorporateAction,
  type PeriodResult,
} from "../lib/score";

const P = periodAfter("2026-11-03"); // overnight

function lookup(p: OffHoursPeriod, close?: number, lastOff?: number, first?: number) {
  const m = new Map<string, number>();
  if (close !== undefined) m.set(p.closeAt, close);
  if (lastOff !== undefined) m.set(p.lastOffAt, lastOff);
  if (first !== undefined) m.set(p.firstAt, first);
  return (iso: string) => m.get(iso);
}

/** A scored result with given predicted/actual moves (close = 100). */
function synth(p: OffHoursPeriod, predicted: number, actual: number): PeriodResult {
  const base = lookup(p, 100, 100 * (1 + predicted), 100 * (1 + actual));
  const after = new Date(Date.parse(p.firstAt) + 3_600_000).toISOString();
  return evaluatePeriod(p, (iso) => (iso === after ? 100 * (1 + actual) + 0.5 : base(iso)));
}

describe("splitLike", () => {
  it.each([
    [0.5, "split 2-for-1"],
    [0.333, "split 3-for-1"],
    [0.25, "split 4-for-1"],
    [0.1, "split 10-for-1"],
    [0.05, "split 20-for-1"],
    [2, "reverse split 1-for-2"],
    [10.2, "reverse split 1-for-10"],
    [0.49, "split 2-for-1"],
    [0.66, null],
    [1.34, null],
    [0.6, null],
    [1, null],
    [0, null],
  ])("splitLike(%f) = %s", (r, v) => expect(splitLike(r, 0.03)).toBe(v));
});

describe("sign", () => {
  it.each([
    [0.01, 1],
    [-0.01, -1],
    [0.0009, 0],
    [-0.0009, 0],
    [0.001, 1],
    [0, 0],
  ])("sign(%f) = %d", (x, s) => expect(sign(x, CONFIG.flatThreshold)).toBe(s));
  it("throws on NaN", () => expect(() => sign(NaN, 0.001)).toThrow());
});

describe("evaluatePeriod", () => {
  it("computes moves, errors and a hit", () => {
    const r = evaluatePeriod(P, lookup(P, 100, 102, 103));
    expect(r.status).toBe("scored");
    expect(r.predicted).toBeCloseTo(0.02);
    expect(r.actual).toBeCloseTo(0.03);
    expect(r.gapError).toBeCloseTo(0.01);
    expect(r.signedError).toBeCloseTo(-0.01);
    expect(r.naiveError).toBeCloseTo(0.03);
    expect(r.direction).toBe("hit");
  });
  it("miss when directions disagree", () => {
    expect(evaluatePeriod(P, lookup(P, 100, 101, 98)).direction).toBe("miss");
  });
  it("flat when predicted move is under the threshold", () => {
    expect(evaluatePeriod(P, lookup(P, 100, 100.05, 102)).direction).toBe("flat");
  });
  it("flat when actual move is under the threshold", () => {
    expect(evaluatePeriod(P, lookup(P, 100, 102, 100.05)).direction).toBe("flat");
  });
  it("overshoot gives positive signed error", () => {
    expect(evaluatePeriod(P, lookup(P, 100, 105, 103)).signedError).toBeCloseTo(0.02);
  });
  it.each([
    [undefined, 101, 102, "close"],
    [100, undefined, 102, "last off-hours"],
    [100, 101, undefined, "first hour"],
    [undefined, undefined, undefined, "close, last off-hours, first hour"],
  ])("missing point(s) -> missing, never interpolated (%s,%s,%s)", (c, l, f, msg) => {
    const r = evaluatePeriod(P, lookup(P, c, l, f));
    expect(r.status).toBe("missing");
    expect(r.reason).toContain(msg);
    expect(r.predicted).toBeUndefined();
  });
  it("zero or negative price -> missing", () => {
    expect(evaluatePeriod(P, lookup(P, 0, 1, 1)).status).toBe("missing");
    expect(evaluatePeriod(P, lookup(P, 100, -1, 1)).status).toBe("missing");
  });
  it("excluded on ex-dividend on the open day, with reason", () => {
    const actions: CorporateAction[] = [{ symbol: "AAPL", date: "2026-11-04", type: "ex_dividend", note: "$0.26" }];
    const r = evaluatePeriod(P, lookup(P, 100, 101, 102), { symbol: "AAPL", actions });
    expect(r.status).toBe("excluded");
    expect(r.reason).toBe("ex-dividend on 2026-11-04 ($0.26)");
  });
  it("excluded on split, even with missing points", () => {
    const r = evaluatePeriod(P, lookup(P), { symbol: "NVDA", actions: [{ symbol: "nvda", date: "2026-11-04", type: "split" }] });
    expect(r.status).toBe("excluded");
    expect(r.reason).toContain("split");
  });
  it("an action for another symbol or day does not exclude", () => {
    const actions: CorporateAction[] = [
      { symbol: "MSFT", date: "2026-11-04", type: "split" },
      { symbol: "AAPL", date: "2026-11-03", type: "split" },
    ];
    expect(evaluatePeriod(P, lookup(P, 100, 101, 102), { symbol: "AAPL", actions }).status).toBe("scored");
  });
  it("a 2-for-1 split-like move (-50%) is excluded as a suspected split", () => {
    const r = evaluatePeriod(P, lookup(P, 100, 50, 49.5));
    expect(r.status).toBe("excluded");
    expect(r.reason).toMatch(/suspected split 2-for-1/);
  });
  it("a 1-for-10 reverse-split-like move is excluded", () => {
    expect(evaluatePeriod(P, lookup(P, 10, 99, 101)).reason).toMatch(/reverse split 1-for-10/);
  });
  it("a large but non-split move (3x ETF, +34%) is scored, not excluded", () => {
    expect(evaluatePeriod(P, lookup(P, 100, 130, 134)).status).toBe("scored");
  });
  it("a -37% move is scored", () => {
    expect(evaluatePeriod(P, lookup(P, 100, 65, 63)).status).toBe("scored");
  });
  it("frozen across the open (09:00 = 10:00 = 11:00) is excluded as stale, not a perfect hit", () => {
    const m = new Map([[P.closeAt, 100], [P.lastOffAt, 102], [P.firstAt, 102], [new Date(Date.parse(P.firstAt) + 3_600_000).toISOString(), 102]]);
    const r = evaluatePeriod(P, (iso) => m.get(iso));
    expect(r.status).toBe("excluded");
    expect(r.reason).toMatch(/frozen across the open/);
  });
  it("frozen 09:00 = 10:00 with no 11:00 point is also excluded", () => {
    expect(evaluatePeriod(P, lookup(P, 100, 102, 102)).status).toBe("excluded");
  });
  it("equal at 09:00 and 10:00 but moving by 11:00 is scored", () => {
    const m = new Map([[P.closeAt, 100], [P.lastOffAt, 102], [P.firstAt, 102], [new Date(Date.parse(P.firstAt) + 3_600_000).toISOString(), 103]]);
    const r = evaluatePeriod(P, (iso) => m.get(iso));
    expect(r.status).toBe("scored");
    expect(r.gapError).toBe(0);
  });
  it("uses a custom config", () => {
    const r = evaluatePeriod(P, lookup(P, 100, 100.5, 101), { config: { ...CONFIG, flatThreshold: 0.01 } });
    expect(r.direction).toBe("flat");
  });
});

describe("aggregate", () => {
  const ps = periodsBetween("2026-10-01T00:00:00.000Z", "2026-11-30T23:00:00.000Z");

  it("perfect token: skill 1, hit rate 100%, Signal", () => {
    const rs = ps.slice(0, 20).map((p, i) => synth(p, (i % 2 ? 1 : -1) * 0.01, (i % 2 ? 1 : -1) * 0.01));
    const s = aggregate(rs);
    expect(s.n).toBe(20);
    expect(s.skill).toBeCloseTo(1);
    expect(s.hitRate).toBe(1);
    expect(s.bias).toBeCloseTo(0);
    expect(s.verdict).toBe("Signal");
  });
  it("frozen token (no off-hours move): skill 0, all flat, Noise", () => {
    const rs = ps.slice(0, 20).map((p) => synth(p, 0, 0.01));
    const s = aggregate(rs);
    expect(s.skill).toBeCloseTo(0);
    expect(s.flats).toBe(20);
    expect(s.hitRate).toBeNull();
    expect(s.verdict).toBe("Noise");
  });
  it("wrong-way token: negative skill, Noise", () => {
    const rs = ps.slice(0, 20).map((p) => synth(p, 0.01, -0.01));
    const s = aggregate(rs);
    expect(s.skill).toBeLessThan(0);
    expect(s.hitRate).toBe(0);
    expect(s.verdict).toBe("Noise");
  });
  it("half-way token: skill 0.5", () => {
    const rs = ps.slice(0, 20).map((p) => synth(p, 0.01, 0.02));
    expect(aggregate(rs).skill).toBeCloseTo(0.5);
    expect(aggregate(rs).bias).toBeCloseTo(-0.01);
  });
  it("n < 15 is Noise even with perfect skill", () => {
    const rs = ps.slice(0, 14).map((p) => synth(p, 0.01, 0.01));
    const s = aggregate(rs);
    expect(s.n).toBe(14);
    expect(s.verdict).toBe("Noise");
    expect(s.verdictReason).toBe("n=14 < 15");
  });
  it("n = 15 can be Signal", () => {
    expect(aggregate(ps.slice(0, 15).map((p) => synth(p, 0.01, 0.01))).verdict).toBe("Signal");
  });
  it("missing and excluded periods are counted but not scored", () => {
    const rs: PeriodResult[] = [
      ...ps.slice(0, 15).map((p) => synth(p, 0.01, 0.01)),
      evaluatePeriod(ps[15], () => undefined),
      evaluatePeriod(ps[16], lookup(ps[16], 100, 50, 50.2)),
    ];
    const s = aggregate(rs);
    expect(s.n).toBe(15);
    expect(s.missing).toBe(1);
    expect(s.excluded).toBe(1);
  });
  it("empty input", () => {
    const s = aggregate([]);
    expect(s).toMatchObject({ n: 0, hitRate: null, skill: null, bias: null, meanGapError: null, verdict: "Noise" });
  });
  it("all-flat actual moves with zero naive error -> skill null", () => {
    const rs = ps.slice(0, 20).map((p) => synth(p, 0.01, 0));
    expect(aggregate(rs).skill).toBeNull();
    expect(aggregate(rs).verdict).toBe("Noise");
  });
  it("mean errors are means over scored periods", () => {
    const rs = [synth(ps[0], 0.01, 0.03), synth(ps[1], 0, 0.01)];
    const s = aggregate(rs);
    expect(s.meanGapError).toBeCloseTo(0.015);
    expect(s.meanNaiveError).toBeCloseTo(0.02);
  });
});

describe("scoreBreakdown", () => {
  it("splits by overnight / weekend / holiday and combines", () => {
    const ps = periodsBetween("2026-10-01T00:00:00.000Z", "2026-11-30T23:00:00.000Z");
    const rs = ps.map((p) => synth(p, 0.01, 0.01));
    const b = scoreBreakdown(rs);
    expect(b.combined.n).toBe(ps.length);
    expect(b.byType.overnight.n + b.byType.weekend.n + b.byType.holiday.n).toBe(ps.length);
    expect(b.byType.holiday.n).toBe(1);
    expect(b.byType.holiday.verdict).toBe("Noise");
    expect(b.byType.weekend.n).toBe(ps.filter((p) => p.type === "weekend").length);
  });
});

describe("verdictFor", () => {
  it.each([
    [30, 0.3, 0.7, "Signal"],
    [30, 0.2, 0.6, "Signal"],
    [30, 0.19, 0.9, "Weak"],
    [30, 0.5, 0.55, "Weak"],
    [30, 0.05, 0.5, "Weak"],
    [30, 0, 0.9, "Noise"],
    [30, 0.5, 0.49, "Noise"],
    [30, -0.1, 0.8, "Noise"],
    [14, 0.9, 1, "Noise"],
    [30, null, 0.8, "Noise"],
    [30, 0.4, null, "Noise"],
  ])("n=%d skill=%s hit=%s -> %s", (n, skill, hit, v) => expect(verdictFor(n, skill, hit).verdict).toBe(v));
});

describe("lookupFromPoints", () => {
  it("normalises timestamps", () => {
    const f = lookupFromPoints([["2026-11-03T21:00:00Z", 10]]);
    expect(f("2026-11-03T21:00:00.000Z")).toBe(10);
    expect(f("2026-11-03T22:00:00.000Z")).toBeUndefined();
  });
});

describe("rankBySkill", () => {
  const mk = (label: string, skill: number | null, verdict: "Signal" | "Weak" | "Noise", n = 20) => ({
    label,
    score: { ...aggregate([]), skill, verdict, n },
  });
  it("orders by skill, Noise last, then n, then label", () => {
    const rows = [mk("C", 0.1, "Weak"), mk("A", 0.9, "Noise", 5), mk("B", 0.4, "Signal"), mk("D", 0.1, "Weak", 40), mk("E", null, "Noise")];
    expect(rankBySkill(rows).map((r) => r.label)).toEqual(["B", "D", "C", "A", "E"]);
  });
});

describe("confidence (never changes the verdict)", () => {
  it("high with good volume and fresh price", () => {
    expect(confidence({ offHoursVolumeUsd: 5_000_000, unchangedHours: 1 })).toEqual({ level: "high", reasons: [] });
  });
  it("medium with only low volume", () => {
    const c = confidence({ offHoursVolumeUsd: 10_000, unchangedHours: 0 });
    expect(c.level).toBe("medium");
    expect(c.reasons[0]).toMatch(/low tokenized volume \(\$10,000/);
  });
  it("low on stale price", () => expect(confidence({ offHoursVolumeUsd: 5e6, unchangedHours: 6 }).level).toBe("low"));
  it("low on pulled liquidity", () => expect(confidence({ offHoursVolumeUsd: 5e6, liquidityPulled: true }).level).toBe("low"));
  it("low on failed security check", () => expect(confidence({ offHoursVolumeUsd: 5e6, securityFailed: true }).level).toBe("low"));
  it("low on two mild reasons", () => expect(confidence({ offHoursVolumeUsd: 1, dexThin: true }).level).toBe("low"));
  it("medium when volume is unknown", () => expect(confidence({}).level).toBe("medium"));
});
