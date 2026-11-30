/**
 * NYSE/Nasdaq regular-session calendar and off-hours periods. Pure; no IO.
 *
 * All session times are America/New_York and converted to UTC with luxon (DST-aware).
 * Regular session 09:30-16:00 ET; early-close days end at 13:00 ET.
 *
 * Off-hours period between session day D0 and the next session day D1:
 *   CLOSE          = hourly point stamped at D0's close hour (16:00 ET, or 13:00 on early close)
 *   LAST OFF-HOURS = hourly point stamped 09:00 ET on D1 (last full hour before the 09:30 open)
 *   FIRST HOUR     = hourly point stamped 10:00 ET on D1 (first hour fully after the open)
 * Hourly points are the first value recorded in their hour, stamped at the hour start.
 */
import { DateTime } from "luxon";

export const NY = "America/New_York";

/** Full-day closures (NYSE published calendars). */
export const HOLIDAYS: Record<string, string> = {
  // 2025
  "2025-01-01": "New Year's Day",
  "2025-01-09": "National Day of Mourning (President Carter)",
  "2025-01-20": "Martin Luther King Jr. Day",
  "2025-02-17": "Washington's Birthday",
  "2025-04-18": "Good Friday",
  "2025-05-26": "Memorial Day",
  "2025-06-19": "Juneteenth",
  "2025-07-04": "Independence Day",
  "2025-09-01": "Labor Day",
  "2025-11-27": "Thanksgiving Day",
  "2025-12-25": "Christmas Day",
  // 2026
  "2026-01-01": "New Year's Day",
  "2026-01-19": "Martin Luther King Jr. Day",
  "2026-02-16": "Washington's Birthday",
  "2026-04-03": "Good Friday",
  "2026-05-25": "Memorial Day",
  "2026-06-19": "Juneteenth",
  "2026-07-03": "Independence Day (observed)",
  "2026-09-07": "Labor Day",
  "2026-11-26": "Thanksgiving Day",
  "2026-12-25": "Christmas Day",
  // 2027
  "2027-01-01": "New Year's Day",
  "2027-01-18": "Martin Luther King Jr. Day",
  "2027-02-15": "Washington's Birthday",
  "2027-03-26": "Good Friday",
  "2027-05-31": "Memorial Day",
  "2027-06-18": "Juneteenth (observed)",
  "2027-07-05": "Independence Day (observed)",
  "2027-09-06": "Labor Day",
  "2027-11-25": "Thanksgiving Day",
  "2027-12-24": "Christmas Day (observed)",
};

/** Early closes at 13:00 ET. */
export const EARLY_CLOSES: Record<string, string> = {
  "2025-07-03": "Day before Independence Day",
  "2025-11-28": "Day after Thanksgiving",
  "2025-12-24": "Christmas Eve",
  "2026-11-27": "Day after Thanksgiving",
  "2026-12-24": "Christmas Eve",
  "2027-11-26": "Day after Thanksgiving",
};

export const CALENDAR_YEARS = [2025, 2026, 2027];

export type PeriodType = "overnight" | "weekend" | "holiday";

export interface OffHoursPeriod {
  /** stable id, e.g. "2026-11-25>2026-11-27" */
  id: string;
  type: PeriodType;
  /** session day the period starts after (ET date) */
  closeDay: string;
  /** session day the period ends on (ET date) */
  openDay: string;
  /** UTC ISO of the CLOSE hourly point */
  closeAt: string;
  /** UTC ISO of the LAST OFF-HOURS hourly point (09:00 ET on openDay) */
  lastOffAt: string;
  /** UTC ISO of the FIRST HOUR hourly point (10:00 ET on openDay) */
  firstAt: string;
  earlyClose: boolean;
  /** closed weekdays inside the period, with names */
  holidays: { date: string; name: string }[];
  /** wall-clock hours from close to 09:30 open */
  hoursClosed: number;
}

function assertDate(d: string): DateTime {
  const dt = DateTime.fromISO(d, { zone: NY });
  if (!dt.isValid || !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error(`bad date: ${d}`);
  const y = dt.year;
  if (!CALENDAR_YEARS.includes(y)) throw new Error(`calendar has no data for ${y}`);
  return dt.startOf("day");
}

export function isHoliday(date: string): boolean {
  assertDate(date);
  return date in HOLIDAYS;
}

export function isEarlyClose(date: string): boolean {
  assertDate(date);
  return date in EARLY_CLOSES;
}

export function isTradingDay(date: string): boolean {
  const dt = assertDate(date);
  return dt.weekday <= 5 && !(date in HOLIDAYS);
}

/** Close time (ET hour, minute) for a trading day. */
export function closeTime(date: string): { hour: number; minute: number } {
  if (!isTradingDay(date)) throw new Error(`${date} is not a trading day`);
  return isEarlyClose(date) ? { hour: 13, minute: 0 } : { hour: 16, minute: 0 };
}

/** UTC ISO for an ET wall-clock time on an ET date. */
export function etToUtc(date: string, hour: number, minute = 0): string {
  const dt = DateTime.fromObject(
    { year: +date.slice(0, 4), month: +date.slice(5, 7), day: +date.slice(8, 10), hour, minute },
    { zone: NY },
  );
  if (!dt.isValid) throw new Error(`invalid ET time ${date} ${hour}:${minute}`);
  return dt.toUTC().toISO({ suppressMilliseconds: false })!;
}

/** ET date (yyyy-MM-dd) of a UTC instant. */
export function utcToEtDate(iso: string): string {
  return DateTime.fromISO(iso, { zone: "utc" }).setZone(NY).toISODate()!;
}

export function addDays(date: string, n: number): string {
  return DateTime.fromISO(date, { zone: NY }).plus({ days: n }).toISODate()!;
}

export function nextTradingDay(date: string): string {
  let d = addDays(date, 1);
  for (let i = 0; i < 15; i++, d = addDays(d, 1)) if (isTradingDay(d)) return d;
  throw new Error(`no trading day within 15 days after ${date}`);
}

export function prevTradingDay(date: string): string {
  let d = addDays(date, -1);
  for (let i = 0; i < 15; i++, d = addDays(d, -1)) if (isTradingDay(d)) return d;
  throw new Error(`no trading day within 15 days before ${date}`);
}

export function tradingDaysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (isTradingDay(d)) out.push(d);
  return out;
}

export function classifyPeriod(closeDay: string, openDay: string): { type: PeriodType; holidays: { date: string; name: string }[] } {
  const holidays: { date: string; name: string }[] = [];
  let weekend = false;
  for (let d = addDays(closeDay, 1); d < openDay; d = addDays(d, 1)) {
    const wd = DateTime.fromISO(d, { zone: NY }).weekday;
    if (wd >= 6) weekend = true;
    else if (d in HOLIDAYS) holidays.push({ date: d, name: HOLIDAYS[d] });
  }
  if (holidays.length) return { type: "holiday", holidays };
  return { type: weekend ? "weekend" : "overnight", holidays };
}

export function periodAfter(closeDay: string): OffHoursPeriod {
  const ct = closeTime(closeDay);
  const openDay = nextTradingDay(closeDay);
  const { type, holidays } = classifyPeriod(closeDay, openDay);
  const closeAt = etToUtc(closeDay, ct.hour, ct.minute);
  const openAt = etToUtc(openDay, 9, 30);
  return {
    id: `${closeDay}>${openDay}`,
    type,
    closeDay,
    openDay,
    closeAt,
    lastOffAt: etToUtc(openDay, 9, 0),
    firstAt: etToUtc(openDay, 10, 0),
    earlyClose: isEarlyClose(closeDay),
    holidays,
    hoursClosed: (Date.parse(openAt) - Date.parse(closeAt)) / 3_600_000,
  };
}

/**
 * All off-hours periods whose CLOSE is at or after `fromUtc` and whose FIRST HOUR point is
 * at or before `toUtc` (i.e. fully observable inside the window).
 */
export function periodsBetween(fromUtc: string, toUtc: string): OffHoursPeriod[] {
  const out: OffHoursPeriod[] = [];
  const start = utcToEtDate(fromUtc);
  const end = utcToEtDate(toUtc);
  for (let d = addDays(start, -1); d <= end; d = addDays(d, 1)) {
    if (!isTradingDay(d)) continue;
    const p = periodAfter(d);
    if (p.closeAt >= new Date(fromUtc).toISOString() && p.firstAt <= new Date(toUtc).toISOString()) out.push(p);
  }
  return out;
}

export type MarketState = "open" | "closed";

/** Is the regular session open at this UTC instant? */
export function marketState(iso: string): MarketState {
  const date = utcToEtDate(iso);
  if (!isTradingDay(date)) return "closed";
  const t = Date.parse(iso);
  const ct = closeTime(date);
  return t >= Date.parse(etToUtc(date, 9, 30)) && t < Date.parse(etToUtc(date, ct.hour, ct.minute)) ? "open" : "closed";
}

/** The off-hours period that contains `iso` (or the next one, if the market is open). */
export function currentPeriod(iso: string): OffHoursPeriod {
  const date = utcToEtDate(iso);
  const t = Date.parse(iso);
  if (isTradingDay(date)) {
    const ct = closeTime(date);
    if (t < Date.parse(etToUtc(date, 9, 30))) return periodAfter(prevTradingDay(date));
    if (t >= Date.parse(etToUtc(date, ct.hour, ct.minute))) return periodAfter(date);
    return periodAfter(date); // open now: the coming period
  }
  return periodAfter(prevTradingDay(date));
}
