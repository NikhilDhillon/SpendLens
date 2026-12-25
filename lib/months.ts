/**
 * Months are named YYYY-MM. Someone can start theirs on another day to match a
 * card statement: with an 11th start, 2026-12 runs from Dec 11 to Jan 10.
 */

/** Every month has a 28th, so no start day is ever skipped. */
export const LAST_START_DAY = 28;

/** A saved start day, or the 1st when there isn't a usable one. */
export function toStartDay(value: unknown) {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= LAST_START_DAY
    ? value
    : 1;
}

/** The month a date falls in. */
export function monthOf(date: string, startDay: number) {
  const month = date.slice(0, 7);
  return Number(date.slice(8, 10)) < startDay ? previousMonth(month) : month;
}

export function previousMonth(month: string) {
  return addMonths(month, -1);
}

/** The first and last dates of a month, both included. */
export function monthRange(month: string, startDay: number) {
  const next = new Date(
    `${addMonths(month, 1)}-${String(startDay).padStart(2, "0")}T12:00:00Z`,
  );
  next.setUTCDate(next.getUTCDate() - 1);
  return {
    start: `${month}-${String(startDay).padStart(2, "0")}`,
    end: next.toISOString().slice(0, 10),
  };
}

/** "December 2026", or "Dec 11, 2026 – Jan 10, 2027". */
export function monthLabel(month: string, startDay: number) {
  if (startDay === 1) {
    return format(`${month}-01`, { month: "long", year: "numeric" });
  }
  const { start, end } = monthRange(month, startDay);
  return `${dayAndYear(start)} – ${dayAndYear(end)}`;
}

/** "December", or "Dec 11 – Jan 10". */
export function monthName(month: string, startDay: number) {
  if (startDay === 1) return format(`${month}-01`, { month: "long" });
  const { start, end } = monthRange(month, startDay);
  return `${dayOnly(start)} – ${dayOnly(end)}`;
}

/** For small spaces: "Dec", or "Dec 11". */
export function monthShortName(month: string, startDay: number) {
  return startDay === 1
    ? monthName(month, startDay).slice(0, 3)
    : dayOnly(monthRange(month, startDay).start);
}

/** For sentences: "in December", or "from Dec 11 to Jan 10". */
export function inMonth(month: string, startDay: number) {
  if (startDay === 1) return `in ${monthName(month, startDay)}`;
  const { start, end } = monthRange(month, startDay);
  return `from ${dayOnly(start)} to ${dayOnly(end)}`;
}

/** Like inMonth, with the year. */
export function inMonthOfYear(month: string, startDay: number) {
  if (startDay === 1) return `in ${monthLabel(month, startDay)}`;
  const { start, end } = monthRange(month, startDay);
  return `from ${dayAndYear(start)} to ${dayAndYear(end)}`;
}

/** 1st, 2nd, 3rd, 11th. */
export function ordinal(day: number) {
  const teen = day % 100 >= 11 && day % 100 <= 13;
  const suffix = teen ? "th" : (["th", "st", "nd", "rd"][day % 10] ?? "th");
  return `${day}${suffix}`;
}

function addMonths(month: string, count: number) {
  const date = new Date(`${month}-01T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + count);
  return date.toISOString().slice(0, 7);
}

function dayOnly(date: string) {
  return format(date, { month: "short", day: "numeric" });
}

function dayAndYear(date: string) {
  return format(date, { month: "short", day: "numeric", year: "numeric" });
}

function format(date: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat("en-CA", { ...options, timeZone: "UTC" }).format(
    new Date(`${date}T12:00:00Z`),
  );
}
