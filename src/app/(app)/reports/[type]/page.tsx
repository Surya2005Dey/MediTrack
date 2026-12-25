import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Eye, FileSpreadsheet, FileText, SearchX } from "lucide-react";
import { EmptyState, Field, PageHeader, Stat } from "@/components/ui";
import { requireOwner } from "@/lib/auth";
import { formatDate, formatMoney, parseDateOnly, todayIn } from "@/lib/format";
import {
  buildReport,
  defaultRange,
  isReportType,
  numericColumns,
  rangeError,
  REPORTS,
  type Cell,
} from "@/services/reports";

/** A year of sales can be very long; the download always has every row. */
const SHOWN = 500;

type Props = {
  params: Promise<{ type: string }>;
  searchParams: Promise<{ from?: string | string[]; to?: string | string[] }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { type } = await params;
  return { title: isReportType(type) ? REPORTS[type].title : "Report" };
}

/** The same report as the download, to read before downloading it. */
export default async function ReportPage({ params, searchParams }: Props) {
  const user = await requireOwner();
  const { type } = await params;
  if (!isReportType(type)) notFound();

  const { timezone, currency, expiryAlertDays } = user.pharmacy;
  const { title, description, ranged } = REPORTS[type];
  const query = await searchParams;
  const fallback = defaultRange(timezone);
  const range = ranged
    ? {
        from: (typeof query.from === "string" && query.from) || fallback.from,
        to: (typeof query.to === "string" && query.to) || fallback.to,
      }
    : fallback;
  const problem = rangeError(range);
  const report = problem
    ? null
    : await buildReport(type, { pharmacyId: user.pharmacyId, timezone, expiryAlertDays }, range);

  const numeric = new Set(report ? numericColumns(report) : []);
  const text = (c: Cell) => (typeof c === "object" ? formatMoney(c.money, currency) : c);

  return (
    <>
      <Link href="/reports" className="btn-ghost mb-2 -ml-3">
        ← Reports
      </Link>
      <PageHeader title={title} description={description} />

      <form
        method="get"
        action={`/reports/${type}`}
        className="card mb-4 flex flex-wrap items-end gap-3 p-4 sm:p-5"
      >
        {ranged && (
          <>
            <Field label="From">
              <input
                type="date"
                name="from"
                required
                defaultValue={range.from}
                max={fallback.to}
                className="input"
              />
            </Field>
            <Field label="To">
              <input
                type="date"
                name="to"
                required
                defaultValue={range.to}
                max={fallback.to}
                className="input"
              />
            </Field>
            {/* first in the form, so the Enter key shows the report instead of downloading it */}
            <button type="submit" className="btn">
              <Eye className="size-4" aria-hidden />
              View
            </button>
          </>
        )}
        <button
          type="submit"
          formAction={`/api/reports/${type}`}
          name="format"
          value="csv"
          className="btn-secondary"
        >
          <FileSpreadsheet className="size-4" aria-hidden />
          Download CSV
        </button>
        <button
          type="submit"
          formAction={`/api/reports/${type}`}
          name="format"
          value="pdf"
          className="btn-secondary"
        >
          <FileText className="size-4" aria-hidden />
          Download PDF
        </button>
      </form>

      {problem && (
        <p role="alert" className="notice notice-error">
          {problem}
        </p>
      )}

      {report && (
        <>
          <p className="mb-4 text-sm text-slate-600">
            {ranged
              ? `${formatDate(parseDateOnly(range.from))} to ${formatDate(parseDateOnly(range.to))}`
              : `As of ${formatDate(todayIn(timezone))}`}
          </p>
          <div className="mb-4 grid grid-cols-2 gap-4 xl:grid-cols-4">
            {report.summary.map(([label, value]) => (
              <Stat key={label} label={label} value={text(value)} />
            ))}
          </div>

          {report.rows.length === 0 ? (
            <EmptyState title="Nothing in this report" icon={<SearchX />}>
              {ranged ? "Choose other dates to see more." : "There is nothing to show today."}
            </EmptyState>
          ) : (
            <>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      {report.columns.map((column, i) => (
                        <th key={column} className={numeric.has(i) ? "num" : undefined}>
                          {column}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {report.rows.slice(0, SHOWN).map((row, r) => (
                      <tr key={r}>
                        {row.map((cell, i) => (
                          <td
                            key={i}
                            className={numeric.has(i) ? "num whitespace-nowrap" : "whitespace-nowrap"}
                          >
                            {text(cell) === "" ? "—" : text(cell)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {report.rows.length > SHOWN && (
                <p className="mt-3 text-sm text-slate-600">
                  Showing the first {SHOWN} of {report.rows.length} rows. Download the report to see
                  all of them.
                </p>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}
