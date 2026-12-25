import type { Metadata } from "next";
import {
  Boxes,
  CalendarClock,
  Eye,
  FileSpreadsheet,
  FileText,
  PackageMinus,
  Receipt,
  Truck,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { Field, PageHeader } from "@/components/ui";
import { requireOwner } from "@/lib/auth";
import { defaultRange, rangeError, REPORTS, type ReportType } from "@/services/reports";

export const metadata: Metadata = { title: "Reports" };

const ICONS: Record<ReportType, LucideIcon> = {
  stock: Boxes,
  expiry: CalendarClock,
  "low-stock": PackageMinus,
  sales: Receipt,
  purchases: Truck,
  losses: Undo2,
};

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const user = await requireOwner();
  const range = defaultRange(user.pharmacy.timezone);
  // set when a download was refused; the message is worked out here, never taken from the address
  const { from, to } = await searchParams;
  const problem = from && to ? rangeError({ from, to }) : null;

  return (
    <>
      <PageHeader
        title="Reports"
        description="View a report here, or download it as CSV for spreadsheets or PDF for printing."
      />
      {problem && (
        <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {problem}
        </p>
      )}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {(Object.keys(REPORTS) as ReportType[]).map((type) => {
          const report = REPORTS[type];
          const Icon = ICONS[type];
          return (
            <form
              key={type}
              method="get"
              action={`/api/reports/${type}`}
              className="card flex min-w-0 flex-col gap-4"
            >
              <div className="flex items-start gap-3">
                <span
                  aria-hidden
                  className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700"
                >
                  <Icon className="size-5" />
                </span>
                <div className="min-w-0">
                  <h2 className="card-title">{report.title}</h2>
                  <p className="mt-0.5 text-sm text-slate-500">{report.description}</p>
                </div>
              </div>
              {report.ranged && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="From">
                    <input
                      type="date"
                      name="from"
                      required
                      defaultValue={range.from}
                      max={range.to}
                      className="input"
                    />
                  </Field>
                  <Field label="To">
                    <input
                      type="date"
                      name="to"
                      required
                      defaultValue={range.to}
                      max={range.to}
                      className="input"
                    />
                  </Field>
                </div>
              )}
              <div className="mt-auto flex flex-wrap gap-2 border-t border-slate-100 pt-4">
                {/* first in the form, so the Enter key shows the report instead of downloading it */}
                <button
                  type="submit"
                  formAction={`/reports/${type}`}
                  aria-label={`View ${report.title}`}
                  className="btn flex-1 whitespace-nowrap sm:flex-none"
                >
                  <Eye className="size-4" aria-hidden />
                  View
                </button>
                <button
                  type="submit"
                  name="format"
                  value="csv"
                  className="btn-secondary flex-1 whitespace-nowrap sm:flex-none"
                >
                  <FileSpreadsheet className="size-4" aria-hidden />
                  Download CSV
                </button>
                <button
                  type="submit"
                  name="format"
                  value="pdf"
                  className="btn-secondary flex-1 whitespace-nowrap sm:flex-none"
                >
                  <FileText className="size-4" aria-hidden />
                  Download PDF
                </button>
              </div>
            </form>
          );
        })}
      </div>
    </>
  );
}
