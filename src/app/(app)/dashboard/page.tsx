import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowUpToLine,
  Boxes,
  CalendarClock,
  CalendarX2,
  PackageMinus,
  Pill,
  ShieldCheck,
  ShoppingCart,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import {
  AdjustmentsChart,
  ExpiryValueChart,
  SalesProfitChart,
  TopSellersChart,
} from "@/components/charts";
import { EmptyState, fitText, PageHeader, Stat } from "@/components/ui";
import { requireUser, type CurrentUser } from "@/lib/auth";
import { formatMoney } from "@/lib/format";
import { expiryBuckets, getAnalytics } from "@/services/analytics";
import { getInsights, type Insights } from "@/services/insights";
import { ActionCenter } from "./action-center";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const user = await requireUser();
  const insights = await getInsights(user.pharmacyId);
  const isOwner = user.role === "owner";

  return (
    <>
      <PageHeader
        title={isOwner ? "Dashboard" : "Today"}
        description={
          isOwner
            ? "What is at stake, and what to do about it."
            : "Your to-do list for the shelf."
        }
        actions={
          <Link href="/sales" className="btn">
            <ShoppingCart className="size-4" aria-hidden />
            New sale
          </Link>
        }
      />
      {insights.medicines.length === 0 ? (
        <EmptyState title="No medicines yet" icon={<Pill />}>
          <Link href="/inventory" className="link underline">
            Add your first medicine
          </Link>{" "}
          to start seeing risks and actions.
        </EmptyState>
      ) : isOwner ? (
        <OwnerDashboard user={user} insights={insights} />
      ) : (
        <StaffDashboard insights={insights} />
      )}
    </>
  );
}

async function OwnerDashboard({ user, insights }: { user: CurrentUser; insights: Insights }) {
  const { currency, timezone, expiryAlertDays } = user.pharmacy;
  const analytics = await getAnalytics(user.pharmacyId, timezone);
  const money = (v: number) => formatMoney(v, currency);
  const { totals } = insights;
  const atRisk = totals.atRiskValue > 0;
  const RiskIcon = atRisk ? TriangleAlert : ShieldCheck;

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {/* the headline figure: larger than the other numbers, with its own icon per state */}
        <div
          className={`card flex min-w-0 flex-col justify-between gap-4 sm:col-span-2 sm:p-6 xl:row-span-2 ${
            atRisk ? "border-red-300 bg-red-50" : ""
          }`}
        >
          <div className="flex items-center gap-3">
            <span
              aria-hidden
              className={`flex size-11 shrink-0 items-center justify-center rounded-xl ${
                atRisk ? "bg-red-600 text-white" : "bg-emerald-50 text-emerald-700"
              }`}
            >
              <RiskIcon className="size-6" />
            </span>
            <p className="text-lg font-semibold text-slate-900">Money at risk</p>
          </div>
          <div className="@container">
            <p
              style={fitText(money(totals.atRiskValue))}
              className={`text-[min(2.25rem,var(--fit))] leading-tight font-bold tracking-tight wrap-break-word sm:text-[min(3rem,var(--fit))] 2xl:text-[min(3.75rem,var(--fit))] ${
                atRisk ? "text-red-700" : "text-emerald-700"
              }`}
            >
              {money(totals.atRiskValue)}
            </p>
            <p className="mt-2 text-sm text-slate-600">Likely to expire unsold, at cost</p>
          </div>
        </div>
        <Stat
          label="Expired on shelf"
          value={money(totals.expiredValue)}
          hint="Remove and write off"
          tone={totals.expiredValue ? "red" : "green"}
          icon={<CalendarX2 />}
        />
        <Stat
          label={`Expiring within ${expiryAlertDays} days`}
          value={money(totals.expiringSoonValue)}
          hint="Stock at cost"
          tone={totals.expiringSoonValue ? "amber" : "default"}
          icon={<CalendarClock />}
        />
        <div className="*:h-full sm:col-span-2">
          <Stat
            label="Stock value"
            value={money(totals.stockValue)}
            hint={`Unexpired, at cost · ${totals.lowStockCount} low on stock`}
            icon={<Boxes />}
          />
        </div>
      </div>

      <ActionCenter
        title="Action Center"
        actions={insights.actions}
        today={insights.today}
        currency={currency}
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <SalesProfitChart data={analytics.sales} currency={currency} />
        <ExpiryValueChart data={expiryBuckets(insights)} currency={currency} />
        <AdjustmentsChart data={analytics.adjustments} currency={currency} />
        <TopSellersChart data={analytics.topSellers} currency={currency} />
      </div>
    </div>
  );
}

/* Staff see counts and tasks only: nothing about cost or profit is rendered. */
function StaffDashboard({ insights }: { insights: Insights }) {
  const actions = insights.actions.filter((a) => a.type !== "stop_buying");
  const count = (type: string) => actions.filter((a) => a.type === type).length;
  const remove = count("write_off");
  const push = count("sell_first") + count("return");

  return (
    <div className="space-y-8">
      {/* one column between md and lg: the sidebar leaves too little room for three */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 md:grid-cols-1 lg:grid-cols-3">
        <Stat
          label="Expired batches to remove"
          value={remove}
          tone={remove ? "red" : "green"}
          icon={<Trash2 />}
        />
        <Stat
          label="Batches to move first"
          value={push}
          tone={push ? "amber" : "default"}
          icon={<ArrowUpToLine />}
        />
        <Stat
          label="Medicines low on stock"
          value={insights.totals.lowStockCount}
          tone={insights.totals.lowStockCount ? "amber" : "default"}
          icon={<PackageMinus />}
        />
      </div>
      <ActionCenter title="To do today" actions={actions} today={insights.today} />
    </div>
  );
}
