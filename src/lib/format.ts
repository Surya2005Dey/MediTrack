/* Pure helpers, safe to import from client and server code. */

const DAY_MS = 86_400_000;

/** (1, "pen") -> "1 pen", (4, "pen") -> "4 pens". Measures such as ml stay as they are. */
export function units(count: number, unit: string): string {
  if (/^(ml|l|g|mg|kg)$/i.test(unit)) return `${count} ${unit}`;
  // already typed in the plural, such as "tablets"
  if (/[^s]s$/i.test(unit)) return `${count} ${count === 1 ? unit.slice(0, -1) : unit}`;
  if (count === 1) return `${count} ${unit}`;
  return `${count} ${unit}${/(s|x|ch|sh)$/i.test(unit) ? "es" : "s"}`;
}

/** 1250 -> "₹12.50" */
export function formatMoney(minor: number, currency = "INR"): string {
  return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(minor / 100);
}

/** "12.50" -> 1250 */
export function toMinor(value: number | string): number {
  return Math.round(Number(value) * 100);
}

/** Today's calendar date in the pharmacy's timezone, as UTC midnight. */
export function todayIn(timeZone = "Asia/Kolkata", now = new Date()): Date {
  const ymd = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return new Date(`${ymd}T00:00:00.000Z`);
}

/** "2027-03-31" -> UTC midnight */
export function parseDateOnly(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

/** False for dates such as 30 February, which JavaScript would silently move into March. */
export function isRealDate(value: string): boolean {
  const date = parseDateOnly(value);
  return !Number.isNaN(date.getTime()) && toDateInput(date) === value;
}

export function toDateInput(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

export function daysBetween(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / DAY_MS);
}

/** For calendar dates such as expiry: "31 Mar 2027" */
export function formatDate(date: Date | string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(date));
}

/** For timestamps (createdAt), shown in the pharmacy's timezone. */
export function formatDateTime(date: Date | string, timeZone = "Asia/Kolkata"): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  }).format(new Date(date));
}
