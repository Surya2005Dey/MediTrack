import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import {
  CalendarClock,
  ChevronDown,
  Info,
  Package,
  PackagePlus,
  Pencil,
  ShoppingCart,
  TrendingUp,
  TriangleAlert,
  Wallet,
} from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { EmptyState, Field, PageHeader, SectionHeader, Stat } from "@/components/ui";
import { adjustments, purchaseLines, saleLines } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { VELOCITY_WINDOW_DAYS, type BatchRisk } from "@/lib/forecast";
import { formatDate, formatMoney, toDateInput, units } from "@/lib/format";
import { getInsights } from "@/services/insights";
import { adjustBatch, deleteMedicine, updateBatch, updateMedicine } from "../actions";
import { MedicineFields } from "../medicine-fields";
import { StatusBadges } from "../status-badges";

export const metadata: Metadata = { title: "Medicine" };

function ExpiryBadge({ b, alertDays }: { b: BatchRisk; alertDays: number }) {
  if (b.expired) return <span className="badge-red">Expired</span>;
  const label = b.daysToExpiry === 0 ? "Expires today" : `${b.daysToExpiry} days left`;
  return <span className={b.daysToExpiry <= alertDays ? "badge-amber" : "badge-gray"}>{label}</span>;
}

function ReturnBy({ b }: { b: BatchRisk }) {
  if (!b.returnBy || b.daysToReturn === undefined) return <>—</>;
  return (
    <>
      <span className="whitespace-nowrap">{formatDate(b.returnBy)}</span>
      <p className="text-xs text-slate-500">
        {b.daysToReturn < 0
          ? "Return window closed"
          : b.daysToReturn === 0
            ? "Last day today"
            : `${b.daysToReturn} days to return`}
      </p>
    </>
  );
}

function AdjustForm({ b }: { b: BatchRisk }) {
  const returnable = !!b.supplierId && b.daysToReturn !== undefined && b.daysToReturn >= 0;
  const suggestReturn = !b.expired && returnable && b.atRiskQty > 0;
  const reason = b.expired ? "expired" : suggestReturn ? "supplier_return" : "";
  const quantity = b.expired ? b.quantity : suggestReturn ? b.atRiskQty : "";

  return (
    <details className="group/adjust">
      <summary className="btn-secondary min-h-9 list-none px-3 py-1.5 whitespace-nowrap [&::-webkit-details-marker]:hidden">
        Return or remove
        <ChevronDown
          className="size-4 text-slate-500 transition-transform group-open/adjust:rotate-180"
          aria-hidden
        />
      </summary>
      <ActionForm action={adjustBatch} className="mt-3 grid w-56 gap-3">
        <input type="hidden" name="batchId" value={b.id} />
        <Field label="Reason">
          <select className="input" name="reason" required key={reason} defaultValue={reason}>
            <option value="" disabled>
              Choose…
            </option>
            {b.supplierId && <option value="supplier_return">Return to supplier</option>}
            <option value="expired">Write off: expired</option>
            <option value="damaged">Write off: damaged</option>
            <option value="count_correction">Count correction (fewer)</option>
          </select>
        </Field>
        <Field label="Quantity to remove">
          <input
            className="input"
            name="quantity"
            type="number"
            min={1}
            max={b.quantity}
            step={1}
            required
            defaultValue={quantity}
          />
        </Field>
        <Field label="Note (optional)">
          <input className="input" name="note" maxLength={300} />
        </Field>
        <SubmitButton className="btn-danger">Remove from stock</SubmitButton>
      </ActionForm>
    </details>
  );
}

function BatchForm({ b }: { b: BatchRisk }) {
  return (
    <ActionForm
      action={updateBatch}
      className="grid grid-cols-1 items-end gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3 sm:grid-cols-2 sm:p-4 xl:grid-cols-5"
    >
      <input type="hidden" name="batchId" value={b.id} />
      <Field label="Expiry date">
        <input
          className="input"
          name="expiryDate"
          type="date"
          required
          defaultValue={toDateInput(b.expiryDate)}
        />
      </Field>
      <Field label="Batch number">
        <input
          className="input font-mono uppercase"
          name="batchNo"
          required
          maxLength={40}
          defaultValue={b.batchNo}
        />
      </Field>
      <Field label="Cost price per unit">
        <input
          className="input"
          name="costPrice"
          type="number"
          required
          min={0}
          step="0.01"
          defaultValue={(b.costPrice / 100).toFixed(2)}
        />
      </Field>
      <Field label="Selling price per unit">
        <input
          className="input"
          name="sellPrice"
          type="number"
          required
          min={0}
          step="0.01"
          defaultValue={(b.sellPrice / 100).toFixed(2)}
        />
      </Field>
      <SubmitButton>Save batch</SubmitButton>
    </ActionForm>
  );
}

export default async function MedicinePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  // insights are already limited to this pharmacy, so a foreign id is simply "not found"
  const { medicines } = await getInsights(user.pharmacyId);
  const m = medicines.find((x) => x.medicineId === id);
  if (!m) notFound();

  const isOwner = user.role === "owner";
  const { currency, expiryAlertDays, coverDays } = user.pharmacy;

  let canDelete = false;
  if (isOwner && m.batches.length === 0) {
    const { pharmacyId } = user;
    const history = await Promise.all(
      [saleLines, purchaseLines, adjustments].map((table) =>
        db().$count(table, and(eq(table.pharmacyId, pharmacyId), eq(table.medicineId, m.medicineId))),
      ),
    );
    canDelete = history.every((h) => !h);
  }

  return (
    <>
      <Link href="/inventory" className="btn-ghost mb-2 -ml-3">
        ← Inventory
      </Link>
      <PageHeader
        title={m.name}
        description={[m.genericName, m.form, m.shelf && `Shelf ${m.shelf}`]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <>
            {isOwner && (
              <a href="#edit" className="btn-secondary">
                <Pencil className="size-4" aria-hidden />
                Edit
              </a>
            )}
            <Link href={`/purchases?medicine=${m.medicineId}`} className="btn">
              <PackagePlus className="size-4" aria-hidden />
              Add stock
            </Link>
          </>
        }
      />
      <div className="-mt-3 mb-6">
        <StatusBadges m={m} alertDays={expiryAlertDays} />
      </div>

      {/* owners see two more figures: six in rows of three, four in one row */}
      <div
        className={`grid gap-4 sm:grid-cols-2 ${isOwner ? "lg:grid-cols-3" : "xl:grid-cols-4"}`}
      >
        <Stat
          label="Sellable stock"
          icon={<Package />}
          tone={m.stock === 0 ? "red" : m.lowStock ? "amber" : "default"}
          value={units(m.stock, m.unit)}
          hint={m.expiredQty > 0 ? `Plus ${m.expiredQty} expired, not for sale` : undefined}
        />
        <Stat
          label="Selling speed"
          icon={<TrendingUp />}
          value={`${m.dailySales.toFixed(1)} a day`}
          hint={`Average of recent sales (up to ${VELOCITY_WINDOW_DAYS} days)`}
        />
        <Stat
          label="Stock lasts about"
          icon={<CalendarClock />}
          value={m.daysOfStock === null ? "—" : `${m.daysOfStock} days`}
          hint={m.daysOfStock === null ? "No recent sales" : "Stock ÷ selling speed"}
        />
        <Stat
          label="Suggested order"
          icon={<ShoppingCart />}
          value={m.suggestedOrder > 0 ? units(m.suggestedOrder, m.unit) : "Nothing now"}
          tone={m.suggestedOrder > 0 ? "amber" : "default"}
          hint={`Reorder when usable stock is ${m.reorderPoint} or less`}
        />
        {isOwner && (
          <>
            <Stat
              label="Stock value (cost)"
              icon={<Wallet />}
              value={formatMoney(m.stockValue, currency)}
            />
            <Stat
              label="Money at risk"
              icon={<TriangleAlert />}
              value={formatMoney(m.atRiskValue, currency)}
              tone={m.atRiskValue > 0 ? "red" : "green"}
              hint={`${units(m.atRiskQty, m.unit)} likely to expire unsold`}
            />
          </>
        )}
      </div>

      <div className="card mt-4 bg-slate-50 text-sm text-slate-600">
        <p className="flex items-center gap-2 font-semibold text-slate-800">
          <Info className="size-4 shrink-0 text-teal-700" aria-hidden />
          How these numbers are worked out
        </p>
        <ul className="mt-2 max-w-3xl list-disc space-y-1 pl-5 marker:text-slate-400">
          <li>Selling speed is units sold recently divided by the number of days counted.</li>
          <li>
            The earliest-expiry batch sells first. Units that cannot sell before their expiry date,
            at this speed, are counted as at risk.
          </li>
          <li>
            The reorder point is the higher of your minimum ({m.reorderLevel}) and the sales expected
            while the supplier delivers.
          </li>
          <li>
            The suggested order covers delivery time plus {coverDays} more days, ignoring stock that
            is expected to expire.
          </li>
        </ul>
      </div>

      <div className="mt-8">
        <SectionHeader
          title="Batches"
          description="Listed in the order they are sold: first to expire, first out."
        />
      </div>
      {m.batches.length === 0 ? (
        <EmptyState title="No stock" icon={<Package />}>Use “Add stock” to add a batch with its expiry date.</EmptyState>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Batch</th>
                <th>Expiry</th>
                <th className="num">Quantity</th>
                <th className="num">At risk</th>
                <th>Supplier</th>
                <th>Return by</th>
                {isOwner && <th className="num">Cost</th>}
                <th className="num">Price</th>
                {isOwner && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {m.batches.map((b) => (
                <tr
                  key={b.id}
                  id={b.id}
                  className={`[&>td]:align-top ${b.expired ? "bg-red-50/40" : ""}`}
                >
                  <td className="font-mono font-medium whitespace-nowrap">{b.batchNo}</td>
                  <td>
                    <p className="mb-1 whitespace-nowrap">{formatDate(b.expiryDate)}</p>
                    <ExpiryBadge b={b} alertDays={expiryAlertDays} />
                  </td>
                  <td className="num font-medium">{b.quantity}</td>
                  <td className="num">
                    {b.atRiskQty > 0 ? (
                      <>
                        <span className="font-semibold text-red-700">{b.atRiskQty}</span>
                        {isOwner && (
                          <p className="text-xs text-slate-500">
                            {formatMoney(b.atRiskValue, currency)}
                          </p>
                        )}
                      </>
                    ) : (
                      <span className="text-slate-500">—</span>
                    )}
                  </td>
                  <td>{b.supplierName ?? "—"}</td>
                  <td>
                    <ReturnBy b={b} />
                  </td>
                  {isOwner && (
                    <td className="num whitespace-nowrap">{formatMoney(b.costPrice, currency)}</td>
                  )}
                  <td className="num whitespace-nowrap">{formatMoney(b.sellPrice, currency)}</td>
                  {isOwner && (
                    <td>
                      <AdjustForm b={b} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {isOwner && (
        <section id="edit" className="card mt-8 scroll-mt-20">
          <h2 className="card-title mb-4">Edit medicine</h2>
          <ActionForm
            action={updateMedicine}
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
          >
            <input type="hidden" name="medicineId" value={m.medicineId} />
            <MedicineFields values={m} />
            <div className="col-span-full">
              <SubmitButton>Save changes</SubmitButton>
            </div>
          </ActionForm>

          <div className="mt-6 border-t border-slate-100 pt-5">
            <h3 className="font-semibold text-slate-800">Expiry date and prices</h3>
            {m.batches.length === 0 ? (
              <p className="mt-1 text-sm text-slate-600">
                There is no stock yet, so there is no expiry date.{" "}
                <Link href={`/purchases?medicine=${m.medicineId}`} className="link underline">
                  Add stock
                </Link>{" "}
                to enter the quantity and expiry date.
              </p>
            ) : (
              <>
                <p className="mt-1 mb-3 text-sm text-slate-600">
                  Correct what was typed wrongly for a batch. If the quantity is wrong, use “Add
                  stock” for more, or “Return or remove” in the batch list for fewer.
                </p>
                <div className="space-y-3">
                  {m.batches.map((b) => (
                    <BatchForm key={b.id} b={b} />
                  ))}
                </div>
              </>
            )}
          </div>

          {canDelete && (
            <ActionForm action={deleteMedicine} className="mt-5 border-t border-slate-100 pt-4">
              <input type="hidden" name="medicineId" value={m.medicineId} />
              <p className="mb-2 text-sm text-slate-500">
                This medicine has no stock and no history, so it can be deleted.
              </p>
              <SubmitButton className="btn-danger">Delete medicine</SubmitButton>
            </ActionForm>
          )}
        </section>
      )}
    </>
  );
}
