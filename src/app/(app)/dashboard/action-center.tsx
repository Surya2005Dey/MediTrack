import Link from "next/link";
import {
  ArrowUpToLine,
  Ban,
  CalendarClock,
  ChevronDown,
  CircleCheck,
  CircleDashed,
  Clock,
  ListChecks,
  OctagonAlert,
  PackagePlus,
  Trash2,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { EmptyState, SectionHeader } from "@/components/ui";
import { daysBetween, formatDate, formatMoney } from "@/lib/format";
import type { ActionItem, ActionType } from "@/services/insights";

/* Priority reads from the word, the icon shape and how heavy the row's tile is, not only colour. */
const PRIORITY: Record<number, { label: string; badge: string; Icon: LucideIcon; tile: string }> = {
  1: { label: "Urgent", badge: "badge-red", Icon: OctagonAlert, tile: "bg-red-600 text-white" },
  2: { label: "Soon", badge: "badge-amber", Icon: Clock, tile: "bg-amber-100 text-amber-800" },
  3: {
    label: "Later",
    badge: "badge-gray",
    Icon: CircleDashed,
    tile: "border border-slate-300 bg-white text-slate-500",
  },
};

const TYPE: Record<ActionType, { label: string; Icon: LucideIcon }> = {
  add_stock: { label: "Enter stock", Icon: PackagePlus },
  write_off: { label: "Remove", Icon: Trash2 },
  return: { label: "Return", Icon: Undo2 },
  sell_first: { label: "Sell first", Icon: ArrowUpToLine },
  reorder: { label: "Reorder", Icon: PackagePlus },
  stop_buying: { label: "Stop buying", Icon: Ban },
};

const SHOWN = 8;

/** Pass `currency` only for owners: without it no money value is rendered. */
export function ActionCenter({
  title,
  actions,
  today,
  currency,
}: {
  title: string;
  actions: ActionItem[];
  today: Date;
  currency?: string;
}) {
  const row = (a: ActionItem) => {
    const days = a.deadline ? daysBetween(today, a.deadline) : null;
    const priority = PRIORITY[a.priority] ?? PRIORITY[3];
    const type = TYPE[a.type];
    return (
      <li key={a.id} className="flex gap-3 py-4">
        <span
          aria-hidden
          className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${priority.tile}`}
        >
          <type.Icon className="size-5" />
        </span>
        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <div className="min-w-0 flex-1 basis-64">
            <p className="flex flex-wrap items-center gap-2">
              <span className={priority.badge}>
                <priority.Icon className="size-3.5" aria-hidden />
                {priority.label}
              </span>
              <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                {type.label}
              </span>
            </p>
            <p className="mt-1.5 font-semibold break-words text-slate-900">{a.title}</p>
            <p className="mt-0.5 text-sm break-words text-slate-600">{a.detail}</p>
            {a.deadline && days !== null && (
              <p className="mt-1.5 flex items-start gap-1.5 text-xs font-medium text-slate-600">
                <CalendarClock className="size-3.5 shrink-0" aria-hidden />
                <span>
                  {a.type === "return" ? "Return by" : "Expires"} {formatDate(a.deadline)} (
                  {days === 0 ? "today" : `in ${days} day${days === 1 ? "" : "s"}`})
                </span>
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {currency && a.value > 0 && (
              <span className="mr-2 sm:text-right">
                <span className="block text-base font-bold tabular-nums text-slate-900">
                  {formatMoney(a.value, currency)}
                </span>
                <span className="block text-xs text-slate-500">
                  {a.type === "stop_buying" ? "tied up" : "at stake"}
                </span>
              </span>
            )}
            {(a.type === "reorder" || a.type === "add_stock") && (
              <Link href={`/purchases?medicine=${a.medicineId}`} className="btn">
                Add stock
              </Link>
            )}
            <Link href={`/inventory/${a.medicineId}`} className="btn-secondary">
              View
            </Link>
          </div>
        </div>
      </li>
    );
  };

  return (
    <section>
      <SectionHeader
        title={
          <>
            <ListChecks className="size-5 text-teal-700" aria-hidden />
            {title}
            {actions.length > 0 && <span className="badge-gray">{actions.length}</span>}
          </>
        }
      />
      {actions.length === 0 ? (
        <EmptyState title="Nothing to do today" icon={<CircleCheck />}>
          No expired, at-risk or low stock found.
        </EmptyState>
      ) : (
        <div className="card border-slate-300 px-4 py-1 shadow-sm sm:px-5">
          <ul className="divide-y divide-slate-200/70">{actions.slice(0, SHOWN).map(row)}</ul>
          {actions.length > SHOWN && (
            <details className="group border-t border-slate-200/70">
              <summary className="my-1 flex min-h-10 cursor-pointer list-none items-center justify-center gap-1.5 rounded-lg text-sm font-semibold text-teal-800 hover:bg-teal-50 [&::-webkit-details-marker]:hidden">
                Show {actions.length - SHOWN} more
                <ChevronDown
                  className="size-4 transition-transform group-open:rotate-180"
                  aria-hidden
                />
              </summary>
              <ul className="divide-y divide-slate-200/70 border-t border-slate-200/70">
                {actions.slice(SHOWN).map(row)}
              </ul>
            </details>
          )}
        </div>
      )}
    </section>
  );
}
