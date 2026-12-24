import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, desc, eq } from "drizzle-orm";
import {
  Bell,
  CalendarClock,
  CalendarX2,
  CheckCheck,
  PackageMinus,
  RefreshCw,
  TriangleAlert,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { EmptyState, PageHeader } from "@/components/ui";
import { notifications, type NotificationType } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/format";
import { checkNow, markAllRead, markRead } from "./actions";

export const metadata: Metadata = { title: "Alerts" };

const RED = "bg-red-50 text-red-700";
const AMBER = "bg-amber-50 text-amber-800";
const GRAY = "bg-slate-100 text-slate-600";

const TYPES: Record<
  NotificationType,
  { label: string; badge: string; tile: string; Icon: LucideIcon }
> = {
  expired: { label: "Expired", badge: "badge-red", tile: RED, Icon: CalendarX2 },
  return_window: { label: "Return deadline", badge: "badge-red", tile: RED, Icon: Undo2 },
  at_risk: { label: "At risk", badge: "badge-amber", tile: AMBER, Icon: TriangleAlert },
  low_stock: { label: "Low stock", badge: "badge-amber", tile: AMBER, Icon: PackageMinus },
  expiring: { label: "Expiring", badge: "badge-gray", tile: GRAY, Icon: CalendarClock },
};

export default async function AlertsPage() {
  const user = await requireUser();
  const own = eq(notifications.pharmacyId, user.pharmacyId);
  const [alerts, unread] = await Promise.all([
    // unread first, then newest
    db()
      .select()
      .from(notifications)
      .where(own)
      .orderBy(asc(notifications.read), desc(notifications.createdAt))
      .limit(200),
    db().$count(notifications, and(own, eq(notifications.read, false))),
  ]);

  return (
    <>
      <PageHeader
        title="Alerts"
        description="Checked every day. Read status is shared by everyone in the pharmacy."
        actions={
          <>
            <ActionForm action={checkNow} className="flex flex-wrap items-center justify-end gap-2">
              <SubmitButton>
                <RefreshCw className="size-4" aria-hidden />
                Check now
              </SubmitButton>
            </ActionForm>
            {unread > 0 && (
              <form action={markAllRead}>
                <SubmitButton className="btn-secondary">
                  <CheckCheck className="size-4" aria-hidden />
                  Mark all read
                </SubmitButton>
              </form>
            )}
          </>
        }
      />

      {alerts.length === 0 ? (
        <EmptyState title="No alerts" icon={<Bell />}>
          Press “Check now” to look for problems.
        </EmptyState>
      ) : (
        <ul className="space-y-2">
          {alerts.map((a) => {
            const type = TYPES[a.type];
            return (
              <li
                key={a.id}
                className={`flex gap-3 rounded-2xl border border-l-4 p-4 ${
                  a.read
                    ? "border-slate-200 bg-white/50"
                    : "border-slate-200 border-l-teal-600 bg-white shadow-sm"
                }`}
              >
                <span
                  aria-hidden
                  className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${
                    a.read ? GRAY : type.tile
                  }`}
                >
                  <type.Icon className="size-5" />
                </span>
                <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-3">
                  <div className="min-w-0 flex-1 basis-64">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className={type.badge}>{type.label}</span>
                      {!a.read && (
                        <span aria-hidden className="size-2 shrink-0 rounded-full bg-teal-600" />
                      )}
                    </p>
                    <p
                      className={`mt-1.5 break-words ${
                        a.read ? "font-medium text-slate-600" : "font-semibold text-slate-900"
                      }`}
                    >
                      {a.title}
                      {!a.read && <span className="sr-only"> (unread)</span>}
                    </p>
                    <p className="mt-0.5 text-sm break-words text-slate-600">{a.body}</p>
                    <p className="mt-1.5 text-xs text-slate-500">
                      Raised {formatDateTime(a.createdAt, user.pharmacy.timezone)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {a.medicineId && (
                      <Link href={`/inventory/${a.medicineId}`} className="btn-secondary">
                        View
                      </Link>
                    )}
                    {!a.read && (
                      <form action={markRead}>
                        <input type="hidden" name="id" value={a.id} />
                        <SubmitButton className="btn-ghost min-h-10">Mark read</SubmitButton>
                      </form>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
