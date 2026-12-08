import { describe, expect, it } from "vitest";
import type { Snapshot } from "../lib/archive";
import {
  cheapestPersistence, feeIssues, fundingSpread, gapFraming, gapFreeStretches, holdingGap, longestStretch, likelyMismapped, median, missingFunding, settledFunding, settlementTimes, venueSeries,
  type IntervalOf,
} from "../lib/findings";
import type { ExchangeRow, PairRow } from "../lib/markets";

const H = 3_600_000;
const T0 = Date.parse("2026-12-05T00:00:00Z");
const iso = (h: number) => new Date(T0 + h * H - 6 * 60_000).toISOString(); // reading at (h-1):54

describe("settlementTimes", () => {
  it("8h settlements on the UTC clock", () => {
    expect(settlementTimes(T0 - 1, T0 + 24 * H, 8).map((t) => new Date(t).toISOString().slice(11, 16))).toEqual(["00:00", "08:00", "16:00", "00:00"]);
  });
  it("window start is exclusive, end inclusive", () => expect(settlementTimes(T0, T0 + 8 * H, 8)).toEqual([T0 + 8 * H]));
  it("4h and 1h", () => {
    expect(settlementTimes(T0, T0 + 24 * H, 4)).toHaveLength(6);
    expect(settlementTimes(T0, T0 + 24 * H, 1)).toHaveLength(24);
  });
});

describe("settledFunding", () => {
  // hourly readings at :54; 0.01%/8h except a spike between settlements (10:54-14:54)
  const pts = Array.from({ length: 24 }, (_, i) => ({ t: iso(i + 1), rate: i >= 10 && i <= 14 ? -0.002 : 0.0001 }));
  it("uses the reading just before each settlement, so a spike between settlements is never charged", () => {
    const s = settledFunding(pts, 8, 1000, T0, T0 + 24 * H);
    expect(s.expected).toBe(3);
    expect(s.covered).toBe(3);
    expect(s.longPays).toBeCloseTo(0.3); // 3 x $1000 x 0.01%
    expect(s.payments.map((p) => p.read_at.slice(11, 16))).toEqual(["07:54", "15:54", "23:54"]);
  });
  it("a settlement with no reading in the hour before it is missing, not guessed", () => {
    const gappy = pts.filter((p) => !p.t.startsWith("2026-12-05T15"));
    const s = settledFunding(gappy, 8, 1000, T0, T0 + 24 * H);
    expect(s.covered).toBe(2);
    expect(s.longPays).toBeCloseTo(0.2);
  });
  it("4h contract charges twice as often", () => expect(settledFunding(pts.map((p) => ({ ...p, rate: 0.0001 })), 4, 1000, T0, T0 + 24 * H).longPays).toBeCloseTo(0.6));
  it("empty series", () => expect(settledFunding([], 8, 1000, T0, T0 + 24 * H)).toMatchObject({ covered: 0, longPays: 0 }));
});

// ---- a small synthetic archive: 4 venues x 25 hourly readings (00:54 on the day before .. 23:54)
const ex = (slug: string, taker: number | null, maker = 0.02): ExchangeRow => ({ id: 1, slug, name: slug.toUpperCase(), maker_fees: maker, taker_fees: taker, oi_usd: 1e9, liquidity_score: 1 });
const EXCHANGES = [ex("aaa", 0.02), ex("bbb", 0.05), ex("ccc", 0.04), ex("ddd", 0, 0)];
const row = (exSlug: string, rate: number | null, oi = 5e7, vol = 5e7, extra: Partial<PairRow> = {}): PairRow => ({
  ex: exSlug, ex_id: 1, pair: "ETH/USDT", quote: "USDT", base: "ETH", base_xsym: "ETH", base_id: 1027, funding_rate: rate, oi_usd: oi, vol_usd: vol, exclusions: [], outlier: false, last_updated: null, ...extra,
});
const snap = (h: number, rows: PairRow[]): Snapshot => ({ run: iso(h), exchanges: EXCHANGES, pairs: {}, coinSlugs: {}, coinIds: {}, venuePairs: { 1027: rows }, liqCrypto: [], receipts: [] });
const SNAPS = Array.from({ length: 25 }, (_, h) =>
  snap(h, [
    row("aaa", 0.0001), // steady 0.01%/8h
    row("bbb", h < 12 ? -0.0001 : 0.0003), // flips at 11:54
    row("ccc", 0.00005, 5e6), // thin
    row("ddd", 0.0001), // fee reported as 0/0
  ]),
);
const IV: IntervalOf = () => ({ hours: 8, basis: "venue_api", source: "test" });
const ETH = { id: 1027, symbol: "ETH" };
const FROM = T0 - 1; // includes the 00:00 settlement (reading at the previous 23:54)
const TO = T0 + 24 * H;

describe("venueSeries + holdingGap", () => {
  const vs = venueSeries(SNAPS, ETH, EXCHANGES, IV);
  it("one series per venue with fee status", () => {
    expect(vs.map((v) => v.slug).sort()).toEqual(["aaa", "bbb", "ccc", "ddd"]);
    expect(vs.find((v) => v.slug === "ddd")!.feeOk).toBe(false);
  });
  it("same $1,000 long, different bill; thin and fee-less venues are skipped with a reason", () => {
    const g = holdingGap(vs, "ETH", "long", 1000, FROM, TO);
    expect(g.venues.map((v) => v.slug)).toEqual(["aaa", "bbb"]);
    expect(g.skipped).toEqual(expect.arrayContaining([{ slug: "ccc", reason: "thin" }, { slug: "ddd", reason: "fee_not_ok" }]));
    const [a, b] = g.venues;
    expect(a.settlements).toBe(4); // 00:00, 08:00, 16:00, 00:00
    expect(a.fees).toBeCloseTo(0.4);
    expect(a.funding).toBeCloseTo(0.4); // 4 x $0.10
    expect(b.funding).toBeCloseTo(-0.1 - 0.1 + 0.3 + 0.3); // 00:00, 08:00 at -0.01%; 16:00, 00:00 at +0.03%
    expect(b.fees).toBeCloseTo(1.0);
    expect(g.gap).toBeCloseTo(b.total - a.total);
    expect(g.gapFees).toBeCloseTo(0.6);
    expect(g.days).toBeCloseTo(1, 3);
  });
  it("short side flips the funding sign", () => {
    const fa = (side: "long" | "short") => holdingGap(vs, "ETH", side, 1000, FROM, TO).venues.find((v) => v.slug === "aaa")!.funding;
    expect(fa("short")).toBeCloseTo(-fa("long"));
  });
  it("unknown interval is skipped, no gap", () => {
    const g = holdingGap(venueSeries(SNAPS, ETH, EXCHANGES, () => null), "ETH", "long", 1000, FROM, TO);
    expect(g.venues).toHaveLength(0);
    expect(g.gap).toBeNull();
  });
});

describe("gapFraming", () => {
  const leg = (name: string, total: number, funding: number, settlements = 6) => ({ name, total, funding, settlements }) as any;
  const gap = (lo: any, hi: any) =>
    ({ sizeUsd: 1000, from: "2026-12-05T00:00:00.000Z", to: "2026-12-06T19:00:00.000Z", cheapest: lo, priciest: hi, gap: hi.total - lo.total, gapFunding: hi.funding - lo.funding }) as any;
  it("ratio, yearly funding gap and share of margin when both venues charged", () => {
    const fr = gapFraming(gap(leg("MEXC", 0.26, -0.14), leg("HTX", 2.18, 0.98)))!;
    expect(fr.hours).toBe(43);
    expect(fr.signs).toBe("both_charged");
    expect(fr.ratio).toBeCloseTo(2.18 / 0.26);
    expect(fr.fundingGapAnnualPct).toBeCloseTo((1.12 / 1000) * (8760 / 43) * 100); // 22.8%
    expect(fr.marginSharePct).toBeCloseTo((1.92 / 100) * 100); // 10x: $100 margin
    expect(fr.settlements).toEqual({ priciest: 6, cheapest: 6 });
  });
  it("no ratio when one venue paid you", () => {
    const fr = gapFraming(gap(leg("A", -0.5, -1.0), leg("B", 1.5, 1.0)))!;
    expect(fr.signs).toBe("one_paid");
    expect(fr.ratio).toBeNull();
  });
  it("no ratio when both paid you", () => {
    const fr = gapFraming(gap(leg("A", -2, -2.5), leg("B", -0.5, -1)))!;
    expect(fr.signs).toBe("both_paid");
    expect(fr.ratio).toBeNull();
  });
  it("null without two venues", () => {
    expect(gapFraming({ ...gap(leg("A", 1, 0), leg("B", 2, 1)), priciest: null, gap: null })).toBeNull();
  });
  it("holdingGap carries the framing", () => {
    const g = holdingGap(venueSeries(SNAPS, ETH, EXCHANGES, IV), "ETH", "long", 1000, FROM, TO);
    expect(g.framing?.fundingGapAnnualPct).toBeCloseTo((g.gapFunding! / 1000) * (8760 / 24) * 100, 3);
  });
});

describe("fundingSpread", () => {
  it("annualised spread between the cheapest and dearest liquid venue", () => {
    const r = fundingSpread(venueSeries(SNAPS, ETH, EXCHANGES, IV), ETH, FROM, TO)!;
    expect(r.venues).toBe(2);
    // aaa: $0.40 per $1000 per day = 0.04%/day = 14.6%/yr ; bbb: $0.40 too -> spread 0
    expect(r.low.annualPct).toBeCloseTo(14.6, 0);
    expect(r.spreadPct).toBeCloseTo(r.high.annualPct - r.low.annualPct);
  });
  it("needs two liquid venues", () => {
    const one = SNAPS.map((s) => ({ ...s, venuePairs: { 1027: s.venuePairs[1027].filter((p) => p.ex === "aaa") } }));
    expect(fundingSpread(venueSeries(one, ETH, EXCHANGES, IV), ETH, FROM, TO)).toBeNull();
  });
});

describe("cheapestPersistence", () => {
  it("counts hours each venue was cheapest for a long and how often it changed", () => {
    const p = cheapestPersistence(venueSeries(SNAPS, ETH, EXCHANGES, IV), "ETH", "long", FROM - 2 * H, TO);
    expect(p.hours).toBe(25);
    expect(p.counts).toEqual([
      { name: "AAA", hours: 13 },
      { name: "BBB", hours: 12 },
    ]);
    expect(p.changes).toBe(1);
  });
});

describe("data issues", () => {
  it("fee issues", () => {
    const f = feeIssues([...EXCHANGES, ex("frac", 0.0004, 0.0002), ex("none", null)]);
    expect(f.notReported.map((x) => x.slug)).toEqual(["ddd"]);
    expect(f.suspectFraction.map((x) => x.slug)).toEqual(["frac"]);
    expect(f.missing.map((x) => x.slug)).toEqual(["none"]);
  });
  it("missing funding rates by venue", () => {
    const m = missingFunding([row("aaa", null), row("aaa", 0.0001), row("bbb", null), row("aaa", null)]);
    expect(m).toMatchObject({ markets: 4, missing: 3 });
    expect(m.venues[0]).toMatchObject({ slug: "aaa", missing: 2, total: 3 });
  });
  it("mis-mapped markets: same symbol and price as the main coin, different id", () => {
    const rows = [
      row("aaa", 0, 2e9, 1e9, { base: "DOGE", base_id: 74, price: 0.1 }),
      row("bbb", 0, 1e9, 1e9, { base: "DOGE", base_id: 74, price: 0.1002 }),
      row("gate", 0, 1.26e8, 1e9, { base: "DOGE", base_id: 32778, price: 0.0999, pair: "DOGE/USDT" }),
      row("zzz", 0, 5e7, 1e9, { base: "DOGE", base_id: 55555, price: 4.2 }), // a different coin sharing the ticker
    ];
    const m = likelyMismapped(rows);
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ venue: "gate", mappedId: 32778, expectedId: 74, symbol: "DOGE" });
  });
  it("median", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});

describe("gapFreeStretches / longestStretch", () => {
  const h = 3_600_000;
  const times = [0, 1, 2, 10, 11, 12, 13, 20].map((x) => x * h);
  it("splits at gaps over the limit", () => {
    expect(gapFreeStretches(times, 70 * 60_000)).toEqual([[0, 2], [3, 6], [7, 7]]);
    expect(gapFreeStretches([], h)).toEqual([]);
  });
  it("picks the longest stretch, the later one on a tie", () => {
    expect(longestStretch(times, gapFreeStretches(times, 70 * 60_000))).toEqual([3, 6]);
    const tie = [0, 1, 5, 6].map((x) => x * h);
    expect(longestStretch(tie, gapFreeStretches(tie, 70 * 60_000))).toEqual([2, 3]);
  });
});
