/*
 * Minimal CSV writer (RFC 4180) that is safe to open in a spreadsheet.
 * Numbers are written as they are; text that a spreadsheet would run as a formula
 * is prefixed with an apostrophe.
 */

const FORMULA_START = /^(\s*[=+\-@]|[\t\r])/;

export function csvCell(value: string | number): string {
  if (typeof value === "number") return String(value);
  const safe = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function toCsv(headers: string[], rows: (string | number)[][]): string {
  const lines = [headers, ...rows].map((row) => row.map(csvCell).join(","));
  // the byte order mark makes Excel read the file as UTF-8
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
