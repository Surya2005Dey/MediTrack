import { getCurrentUser } from "@/lib/auth";
import { toCsv } from "@/lib/csv";
import { formatDate, formatDateTime, parseDateOnly, toDateInput, todayIn } from "@/lib/format";
import { buildPdf, pdfMoney } from "@/lib/pdf";
import {
  buildReport,
  defaultRange,
  isReportType,
  rangeError,
  REPORTS,
  type Cell,
} from "@/services/reports";

const fail = (status: number, error: string) => Response.json({ error }, { status });

export async function GET(request: Request, { params }: { params: Promise<{ type: string }> }) {
  const user = await getCurrentUser();
  if (!user) return fail(401, "Sign in to download reports.");
  if (user.role !== "owner") return fail(403, "Only the owner can download reports.");

  const { type } = await params;
  if (!isReportType(type)) return fail(404, "Unknown report.");

  const query = new URL(request.url).searchParams;
  const format = query.get("format") ?? "csv";
  if (format !== "csv" && format !== "pdf") return fail(400, "Format must be csv or pdf.");

  const { timezone, currency, name, expiryAlertDays } = user.pharmacy;
  const fallback = defaultRange(timezone);
  const range = {
    from: query.get("from") || fallback.from,
    to: query.get("to") || fallback.to,
  };
  const { ranged, title } = REPORTS[type];
  if (ranged) {
    const problem = rangeError(range);
    if (problem) {
      // a person sent here by the form sees the message on the page it came from
      if (request.headers.get("accept")?.includes("text/html"))
        return Response.redirect(new URL(`/reports?${new URLSearchParams(range)}`, request.url), 303);
      return fail(400, problem);
    }
  }

  const report = await buildReport(
    type,
    { pharmacyId: user.pharmacyId, timezone, expiryAlertDays },
    ranged ? range : fallback,
  );

  const period = ranged ? `${range.from}_to_${range.to}` : toDateInput(todayIn(timezone));
  const headers = {
    "Content-Disposition": `attachment; filename="meditrack-${type}-${period}.${format}"`,
    "Cache-Control": "no-store",
  };

  if (format === "csv") {
    // money as plain decimals so spreadsheets can add it up
    const plain = (c: Cell) => (typeof c === "object" ? c.money / 100 : c);
    const columns = report.columns.map((column, i) =>
      report.rows.some((row) => typeof row[i] === "object") ? `${column} (${currency})` : column,
    );
    return new Response(
      toCsv(
        columns,
        report.rows.map((row) => row.map(plain)),
      ),
      { headers: { ...headers, "Content-Type": "text/csv; charset=utf-8" } },
    );
  }

  const text = (c: Cell) => (typeof c === "object" ? pdfMoney(c.money, currency) : String(c));
  const pdf = buildPdf({
    title,
    subtitle: [
      name,
      ranged
        ? `Period: ${formatDate(parseDateOnly(range.from))} to ${formatDate(parseDateOnly(range.to))}`
        : `As of ${formatDate(todayIn(timezone))}`,
      `Generated ${formatDateTime(new Date(), timezone)} by ${user.name}`,
    ],
    summary: report.summary.map(([label, value]) => [label, text(value)]),
    headers: report.columns,
    rows: report.rows.map((row) => row.map(text)),
    numeric: report.columns.flatMap((_, i) =>
      report.rows.length && report.rows.every((row) => typeof row[i] !== "string") ? [i] : [],
    ),
  });
  return new Response(pdf, { headers: { ...headers, "Content-Type": "application/pdf" } });
}
