import type { Metadata } from "next";
import Link from "next/link";
import { PackagePlus, Pill, Search, SearchX } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { AddPanel } from "@/components/add-panel";
import { EmptyState, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { formatDate, formatMoney, units } from "@/lib/format";
import { getInsights, type MedicineInsight } from "@/services/insights";
import { createMedicine } from "./actions";
import { MedicineFields } from "./medicine-fields";
import { isExpiringSoon, StatusBadges } from "./status-badges";

export const metadata: Metadata = { title: "Inventory" };

const FILTERS = {
  all: "All medicines",
  low: "Low or out of stock",
  expiring: "Expiring soon",
  expired: "Expired on shelf",
  risk: "May not sell in time",
  over: "Overstocked",
};
type Filter = keyof typeof FILTERS;

function matches(m: MedicineInsight, filter: Filter, alertDays: number) {
  switch (filter) {
    case "low":
      return m.lowStock || m.stock === 0;
    case "expiring":
      return isExpiringSoon(m, alertDays);
    case "expired":
      return m.expiredQty > 0;
    case "risk":
      return m.atRiskQty > 0;
    case "over":
      return m.overstock;
    default:
      return true;
  }
}

export default async function InventoryPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; filter?: string | string[] }>;
}) {
  const user = await requireUser();
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim() : "";
  const filter: Filter =
    typeof params.filter === "string" && Object.hasOwn(FILTERS, params.filter)
      ? (params.filter as Filter)
      : "all";

  const { medicines } = await getInsights(user.pharmacyId);
  const isOwner = user.role === "owner";
  const { currency, expiryAlertDays } = user.pharmacy;
  const needle = q.toLowerCase();
  const shown = medicines.filter(
    (m) =>
      matches(m, filter, expiryAlertDays) &&
      (!needle ||
        [m.name, m.genericName, m.shelf, ...m.batches.map((b) => b.batchNo)].some((v) =>
          v?.toLowerCase().includes(needle),
        )),
  );

  return (
    <>
      <PageHeader
        title="Inventory"
        description="Every medicine, what is left and what needs attention."
        actions={
          <Link href="/purchases" className="btn">
            <PackagePlus className="size-4" aria-hidden />
            Receive stock
          </Link>
        }
      />

      <AddPanel title="Add a medicine" startOpen={medicines.length === 0}>
        <ActionForm
          action={createMedicine}
          className="grid grid-cols-1 gap-4 border-t border-slate-100 p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-3"
        >
          <MedicineFields />
          <div className="col-span-full">
            <SubmitButton>Add medicine</SubmitButton>
          </div>
        </ActionForm>
      </AddPanel>

      {medicines.length === 0 ? (
        <EmptyState title="No medicines yet" icon={<Pill />}>
          Add your first medicine above, then receive its stock.
        </EmptyState>
      ) : (
        <>
          <form
            className="mb-4 grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:flex sm:flex-wrap"
            role="search"
          >
            <div className="relative col-span-2 sm:w-80">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-500"
                aria-hidden
              />
              <input
                className="input pl-9"
                type="search"
                name="q"
                defaultValue={q}
                key={`q:${q}`}
                placeholder="Name, shelf or batch number"
                aria-label="Search medicines"
              />
            </div>
            <select
              className="input sm:w-56"
              name="filter"
              defaultValue={filter}
              key={`f:${filter}`}
              aria-label="Filter by status"
            >
              {Object.entries(FILTERS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <button className="btn-secondary">Search</button>
          </form>

          {shown.length === 0 ? (
            <EmptyState title="Nothing matches" icon={<SearchX />}>
              <Link href="/inventory" className="link">
                Show all medicines
              </Link>
            </EmptyState>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Medicine</th>
                    <th>Shelf</th>
                    <th className="num">In stock</th>
                    <th>Next expiry</th>
                    <th>Status</th>
                    {isOwner && <th className="num">Money at risk</th>}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((m) => {
                    const next = m.batches.find((b) => !b.expired);
                    return (
                      <tr key={m.medicineId}>
                        <td className="min-w-44">
                          <Link href={`/inventory/${m.medicineId}`} className="link">
                            {m.name}
                          </Link>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {[m.genericName, m.form].filter(Boolean).join(" · ")}
                          </p>
                        </td>
                        <td className="whitespace-nowrap text-slate-600">{m.shelf || "—"}</td>
                        <td
                          className={`num font-medium whitespace-nowrap ${
                            m.stock === 0 ? "text-red-700" : m.lowStock ? "text-amber-800" : ""
                          }`}
                        >
                          {units(m.stock, m.unit)}
                        </td>
                        <td
                          className={`whitespace-nowrap tabular-nums ${
                            next && next.daysToExpiry <= expiryAlertDays
                              ? "font-medium text-amber-800"
                              : ""
                          }`}
                        >
                          {next ? formatDate(next.expiryDate) : "—"}
                        </td>
                        <td className="min-w-52">
                          <StatusBadges m={m} alertDays={expiryAlertDays} />
                        </td>
                        {isOwner && (
                          <td
                            className={`num whitespace-nowrap ${
                              m.atRiskValue > 0 ? "font-semibold text-red-700" : "text-slate-500"
                            }`}
                          >
                            {m.atRiskValue > 0 ? formatMoney(m.atRiskValue, currency) : "—"}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </>
  );
}
