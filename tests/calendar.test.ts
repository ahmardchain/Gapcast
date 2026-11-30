import { describe, expect, it } from "vitest";
import {
  addDays,
  classifyPeriod,
  closeTime,
  currentPeriod,
  etToUtc,
  EARLY_CLOSES,
  HOLIDAYS,
  isEarlyClose,
  isHoliday,
  isTradingDay,
  marketState,
  nextTradingDay,
  periodAfter,
  periodsBetween,
  prevTradingDay,
  tradingDaysBetween,
  utcToEtDate,
} from "../lib/calendar";

describe("etToUtc / DST", () => {
  it.each([
    // EDT (UTC-4) before Nov 1 2026
    ["2026-10-30", 16, 0, "2026-10-30T20:00:00.000Z"],
    ["2026-10-30", 9, 30, "2026-10-30T13:30:00.000Z"],
    ["2026-10-30", 9, 0, "2026-10-30T13:00:00.000Z"],
    ["2026-10-30", 10, 0, "2026-10-30T14:00:00.000Z"],
    // EST (UTC-5) from Nov 1 2026
    ["2026-11-02", 9, 0, "2026-11-02T14:00:00.000Z"],
    ["2026-11-02", 10, 0, "2026-11-02T15:00:00.000Z"],
    ["2026-11-02", 16, 0, "2026-11-02T21:00:00.000Z"],
    ["2026-11-27", 13, 0, "2026-11-27T18:00:00.000Z"],
    // spring forward Mar 8 2026
    ["2026-03-06", 16, 0, "2026-03-06T21:00:00.000Z"],
    ["2026-03-09", 9, 0, "2026-03-09T13:00:00.000Z"],
    ["2026-03-09", 16, 0, "2026-03-09T20:00:00.000Z"],
    // summer / winter
    ["2026-07-15", 16, 0, "2026-07-15T20:00:00.000Z"],
    ["2026-12-15", 16, 0, "2026-12-15T21:00:00.000Z"],
    ["2026-01-02", 9, 30, "2026-01-02T14:30:00.000Z"],
  ])("%s %d:%d ET -> %s", (d, h, m, out) => {
    expect(etToUtc(d, h, m)).toBe(out);
  });

  it.each([
    ["2026-11-02T04:59:00.000Z", "2026-11-01"],
    ["2026-11-02T05:00:00.000Z", "2026-11-02"],
    ["2026-10-31T03:59:00.000Z", "2026-10-30"],
    ["2026-10-31T04:00:00.000Z", "2026-10-31"],
    ["2026-11-26T15:00:00.000Z", "2026-11-26"],
  ])("utcToEtDate(%s) = %s", (iso, d) => expect(utcToEtDate(iso)).toBe(d));
});

describe("trading days", () => {
  it.each([
    ["2026-11-26", false], // Thanksgiving
    ["2026-11-27", true], // early close but open
    ["2026-11-28", false], // Saturday
    ["2026-11-29", false], // Sunday
    ["2026-11-30", true],
    ["2026-12-25", false],
    ["2026-12-24", true],
    ["2026-07-03", false],
    ["2026-07-02", true],
    ["2026-04-03", false],
    ["2026-01-19", false],
    ["2026-02-16", false],
    ["2026-05-25", false],
    ["2026-06-19", false],
    ["2026-09-07", false],
    ["2026-10-12", true], // Columbus Day: NYSE open
    ["2026-11-11", true], // Veterans Day: NYSE open
    ["2026-11-03", true], // Election Day: open
    ["2027-12-24", false],
    ["2027-07-05", false],
    ["2025-01-09", false],
  ])("isTradingDay(%s) = %s", (d, v) => expect(isTradingDay(d)).toBe(v));

  it("all listed holidays are weekdays", () => {
    for (const d of Object.keys(HOLIDAYS)) {
      const wd = new Date(`${d}T12:00:00Z`).getUTCDay();
      expect(wd, d).not.toBe(0);
      expect(wd, d).not.toBe(6);
    }
  });
  it("early closes are trading days and not holidays", () => {
    for (const d of Object.keys(EARLY_CLOSES)) {
      expect(isTradingDay(d), d).toBe(true);
      expect(isHoliday(d), d).toBe(false);
    }
  });
  it("Thanksgiving 2026 is a holiday, Nov 27 an early close", () => {
    expect(isHoliday("2026-11-26")).toBe(true);
    expect(isEarlyClose("2026-11-27")).toBe(true);
    expect(isEarlyClose("2026-11-25")).toBe(false);
  });
  it("closeTime is 13:00 on early close, 16:00 otherwise", () => {
    expect(closeTime("2026-11-27")).toEqual({ hour: 13, minute: 0 });
    expect(closeTime("2026-12-24")).toEqual({ hour: 13, minute: 0 });
    expect(closeTime("2026-11-25")).toEqual({ hour: 16, minute: 0 });
  });
  it("closeTime throws on a holiday or weekend", () => {
    expect(() => closeTime("2026-11-26")).toThrow();
    expect(() => closeTime("2026-11-28")).toThrow();
  });
  it("rejects years outside the calendar and malformed dates", () => {
    expect(() => isTradingDay("2024-11-26")).toThrow(/no data/);
    expect(() => isTradingDay("2028-01-03")).toThrow(/no data/);
    expect(() => isTradingDay("2026-13-01")).toThrow();
    expect(() => isTradingDay("26-11-01")).toThrow();
  });
  it.each([
    ["2026-11-25", "2026-11-27"],
    ["2026-11-27", "2026-11-30"],
    ["2026-12-24", "2026-12-28"],
    ["2026-12-31", "2027-01-04"],
    ["2026-07-02", "2026-07-06"],
    ["2026-04-02", "2026-04-06"],
    ["2026-01-16", "2026-01-20"],
    ["2026-11-02", "2026-11-03"],
    ["2026-11-28", "2026-11-30"],
  ])("nextTradingDay(%s) = %s", (a, b) => expect(nextTradingDay(a)).toBe(b));
  it.each([
    ["2026-11-27", "2026-11-25"],
    ["2026-11-30", "2026-11-27"],
    ["2027-01-04", "2026-12-31"],
    ["2026-11-29", "2026-11-27"],
  ])("prevTradingDay(%s) = %s", (a, b) => expect(prevTradingDay(a)).toBe(b));
  it("counts trading days in November 2026 (20)", () => {
    expect(tradingDaysBetween("2026-11-01", "2026-11-30")).toHaveLength(20);
    expect(tradingDaysBetween("2026-11-01", "2026-11-30")).not.toContain("2026-11-26");
  });
  it("addDays crosses DST without skipping a date", () => {
    expect(addDays("2026-10-31", 1)).toBe("2026-11-01");
    expect(addDays("2026-11-01", 1)).toBe("2026-11-02");
    expect(addDays("2026-03-08", 1)).toBe("2026-03-09");
  });
});

describe("periodAfter", () => {
  it("weeknight overnight in EST", () => {
    const p = periodAfter("2026-11-03");
    expect(p).toMatchObject({
      id: "2026-11-03>2026-11-04",
      type: "overnight",
      closeAt: "2026-11-03T21:00:00.000Z",
      lastOffAt: "2026-11-04T14:00:00.000Z",
      firstAt: "2026-11-04T15:00:00.000Z",
      earlyClose: false,
      hoursClosed: 17.5,
    });
  });
  it("weeknight overnight in EDT", () => {
    const p = periodAfter("2026-10-28");
    expect(p.closeAt).toBe("2026-10-28T20:00:00.000Z");
    expect(p.lastOffAt).toBe("2026-10-29T13:00:00.000Z");
    expect(p.firstAt).toBe("2026-10-29T14:00:00.000Z");
    expect(p.hoursClosed).toBe(17.5);
  });
  it("weekend across the Nov 1 DST change is 66.5h, not 65.5h", () => {
    const p = periodAfter("2026-10-30");
    expect(p.type).toBe("weekend");
    expect(p.openDay).toBe("2026-11-02");
    expect(p.closeAt).toBe("2026-10-30T20:00:00.000Z");
    expect(p.lastOffAt).toBe("2026-11-02T14:00:00.000Z");
    expect(p.firstAt).toBe("2026-11-02T15:00:00.000Z");
    expect(p.hoursClosed).toBe(66.5);
  });
  it("normal weekend is 65.5h", () => {
    expect(periodAfter("2026-11-06").hoursClosed).toBe(65.5);
    expect(periodAfter("2026-11-06").type).toBe("weekend");
  });
  it("weekend across the March DST change is 64.5h", () => {
    const p = periodAfter("2026-03-06");
    expect(p.hoursClosed).toBe(64.5);
    expect(p.lastOffAt).toBe("2026-03-09T13:00:00.000Z");
  });
  it("Thanksgiving: Wed close -> Fri, holiday type, named", () => {
    const p = periodAfter("2026-11-25");
    expect(p.type).toBe("holiday");
    expect(p.openDay).toBe("2026-11-27");
    expect(p.holidays).toEqual([{ date: "2026-11-26", name: "Thanksgiving Day" }]);
    expect(p.lastOffAt).toBe("2026-11-27T14:00:00.000Z");
    expect(p.firstAt).toBe("2026-11-27T15:00:00.000Z");
    expect(p.hoursClosed).toBe(41.5);
  });
  it("early close Nov 27: CLOSE at 13:00 ET, then a weekend", () => {
    const p = periodAfter("2026-11-27");
    expect(p.earlyClose).toBe(true);
    expect(p.type).toBe("weekend");
    expect(p.closeAt).toBe("2026-11-27T18:00:00.000Z");
    expect(p.openDay).toBe("2026-11-30");
    expect(p.hoursClosed).toBe(68.5);
  });
  it("Christmas 2026: early close Thu -> Mon, holiday beats weekend", () => {
    const p = periodAfter("2026-12-24");
    expect(p.type).toBe("holiday");
    expect(p.earlyClose).toBe(true);
    expect(p.closeAt).toBe("2026-12-24T18:00:00.000Z");
    expect(p.openDay).toBe("2026-12-28");
  });
  it("New Year 2027 crosses the year boundary", () => {
    const p = periodAfter("2026-12-31");
    expect(p.type).toBe("holiday");
    expect(p.openDay).toBe("2027-01-04");
    expect(p.holidays.map((h) => h.date)).toEqual(["2027-01-01"]);
  });
  it.each([
    ["2026-01-16", "2026-01-20", "Martin Luther King Jr. Day"],
    ["2026-02-13", "2026-02-17", "Washington's Birthday"],
    ["2026-04-02", "2026-04-06", "Good Friday"],
    ["2026-05-22", "2026-05-26", "Memorial Day"],
    ["2026-06-18", "2026-06-22", "Juneteenth"],
    ["2026-07-02", "2026-07-06", "Independence Day (observed)"],
    ["2026-09-04", "2026-09-08", "Labor Day"],
  ])("holiday period after %s opens %s (%s)", (c, o, name) => {
    const p = periodAfter(c);
    expect(p.type).toBe("holiday");
    expect(p.openDay).toBe(o);
    expect(p.holidays[0].name).toBe(name);
  });
  it("LAST OFF-HOURS is always 30 min before the open and FIRST 30 min after", () => {
    for (const d of tradingDaysBetween("2026-10-01", "2026-12-31")) {
      const p = periodAfter(d);
      expect(Date.parse(p.firstAt) - Date.parse(p.lastOffAt)).toBe(3_600_000);
      expect(Date.parse(etToUtc(p.openDay, 9, 30)) - Date.parse(p.lastOffAt)).toBe(1_800_000);
    }
  });
  it("throws for a non-trading close day", () => {
    expect(() => periodAfter("2026-11-26")).toThrow();
  });
});

describe("classifyPeriod", () => {
  it("adjacent weekdays = overnight", () => expect(classifyPeriod("2026-11-03", "2026-11-04").type).toBe("overnight"));
  it("Fri->Mon = weekend", () => expect(classifyPeriod("2026-11-06", "2026-11-09").type).toBe("weekend"));
  it("Wed->Fri over a holiday = holiday", () => expect(classifyPeriod("2026-11-25", "2026-11-27").type).toBe("holiday"));
});

describe("periodsBetween", () => {
  it("Nov 2026: 20 fully observable periods from Oct 30 close to Nov 30 10:00 ET", () => {
    const ps = periodsBetween("2026-10-30T20:00:00.000Z", "2026-11-30T15:00:00.000Z");
    expect(ps[0].id).toBe("2026-10-30>2026-11-02");
    expect(ps[ps.length - 1].id).toBe("2026-11-27>2026-11-30");
    expect(ps.filter((p) => p.type === "holiday")).toHaveLength(1);
    expect(ps.filter((p) => p.type === "weekend")).toHaveLength(5);
    expect(ps).toHaveLength(20);
  });
  it("excludes a period whose first hour is still in the future", () => {
    const ps = periodsBetween("2026-11-25T00:00:00.000Z", "2026-11-27T14:59:00.000Z");
    expect(ps.map((p) => p.id)).not.toContain("2026-11-25>2026-11-27");
  });
  it("includes it once the first hour point exists", () => {
    const ps = periodsBetween("2026-11-25T00:00:00.000Z", "2026-11-27T15:00:00.000Z");
    expect(ps.map((p) => p.id)).toContain("2026-11-25>2026-11-27");
  });
  it("excludes a period whose close is before the window", () => {
    const ps = periodsBetween("2026-11-03T21:00:01.000Z", "2026-11-05T16:00:00.000Z");
    expect(ps.map((p) => p.id)).toEqual(["2026-11-04>2026-11-05"]);
  });
  it("ids are unique and ordered", () => {
    const ps = periodsBetween("2026-10-01T00:00:00.000Z", "2026-12-31T23:00:00.000Z");
    const ids = ps.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual(ids);
  });
});

describe("marketState / currentPeriod", () => {
  it.each([
    ["2026-11-30T14:29:00.000Z", "closed"],
    ["2026-11-30T14:30:00.000Z", "open"],
    ["2026-11-30T20:59:00.000Z", "open"],
    ["2026-11-30T21:00:00.000Z", "closed"],
    ["2026-11-27T17:59:00.000Z", "open"],
    ["2026-11-27T18:00:00.000Z", "closed"],
    ["2026-11-26T16:00:00.000Z", "closed"],
    ["2026-11-28T16:00:00.000Z", "closed"],
    ["2026-10-30T13:30:00.000Z", "open"],
    ["2026-10-30T19:59:00.000Z", "open"],
    ["2026-10-30T20:00:00.000Z", "closed"],
  ])("%s is %s", (iso, s) => expect(marketState(iso)).toBe(s));
  it.each([
    ["2026-11-26T16:00:00.000Z", "2026-11-25>2026-11-27"],
    ["2026-11-27T08:00:00.000Z", "2026-11-25>2026-11-27"],
    ["2026-11-27T19:00:00.000Z", "2026-11-27>2026-11-30"],
    ["2026-11-29T12:00:00.000Z", "2026-11-27>2026-11-30"],
    ["2026-11-30T10:00:00.000Z", "2026-11-27>2026-11-30"],
    ["2026-11-30T22:00:00.000Z", "2026-11-30>2026-12-01"],
    ["2026-11-30T16:00:00.000Z", "2026-11-30>2026-12-01"],
  ])("currentPeriod(%s) = %s", (iso, id) => expect(currentPeriod(iso).id).toBe(id));
});
