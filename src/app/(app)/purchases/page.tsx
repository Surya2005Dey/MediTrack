import type { Metadata } from "next";
import Link from "next/link";
import { asc, desc, eq } from "drizzle-orm";
import { Package, Pill } from "lucide-react";
import { EmptyState, PageHeader, SectionHeader } from "@/components/ui";
import { withPurchaseLines } from "@/db/lines";
import {
  batches,
  medicines as medicineRows,
  purchaseLines,
  purchases as purchaseRows,
  suppliers as supplierRows,
} from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatDate, formatDateTime, formatMoney, todayIn, toDateInput } from "@/lib/format";
import { PurchaseForm, type MedicineOption } from "./purchase-form";

export const metadata: Metadata = { title: "Stock in" };

export default async function PurchasesPage({
  searchParams,
}: {
  searchParams: Promise<{ medicine?: string | string[] }>;
}) {
  const user = await requireUser();
  const { medicine } = await searchParams;
  const { pharmacyId } = user;
  const isOwner = user.role === "owner";
  const { currency, timezone } = user.pharmacy;

  const [medicines, suppliers, latest, purchases, newestBatches] = await Promise.all([
    db()
      .select()
      .from(medicineRows)
      .where(eq(medicineRows.pharmacyId, pharmacyId))
      .orderBy(asc(medicineRows.name)),
    db()
      .select()
      .from(supplierRows)
      .where(eq(supplierRows.pharmacyId, pharmacyId))
      .orderBy(asc(supplierRows.name)),
    // the last stock-in line of each medicine, to prefill prices and supplier
    db()
      .selectDistinctOn([purchaseLines.medicineId], {
        medicineId: purchaseLines.medicineId,
        costPrice: purchaseLines.costPrice,
        sellPrice: purchaseLines.sellPrice,
        supplierId: purchaseRows.supplierId,
      })
      .from(purchaseLines)
      .innerJoin(purchaseRows, eq(purchaseRows.id, purchaseLines.purchaseId))
      .where(eq(purchaseLines.pharmacyId, pharmacyId))
      .orderBy(asc(purchaseLines.medicineId), desc(purchaseRows.createdAt), asc(purchaseLines.lineNo)),
    db()
      .select()
      .from(purchaseRows)
      .where(eq(purchaseRows.pharmacyId, pharmacyId))
      .orderBy(desc(purchaseRows.createdAt))
      .limit(20)
      .then((rows) => withPurchaseLines(pharmacyId, rows)),
    db()
      .select()
      .from(batches)
      .where(eq(batches.pharmacyId, pharmacyId))
      .orderBy(asc(batches.createdAt)),
  ]);

  const latestById = new Map<
    string,
    { costPrice: number; sellPrice: number; supplierId: string | null }
  >([
    ...newestBatches.map((b) => [b.medicineId, b] as const),
    ...latest.map((l) => [l.medicineId, l] as const),
  ]);
  const options: MedicineOption[] = medicines.map((m) => {
    const last = latestById.get(m.id);
    return {
      id: m.id,
      name: m.name,
      unit: m.unit,
      lastSell: last ? (last.sellPrice / 100).toFixed(2) : undefined,
      lastCost: last && isOwner ? (last.costPrice / 100).toFixed(2) : undefined,
    };
  });

  const prefill =
    typeof medicine === "string" && options.some((o) => o.id === medicine) ? medicine : "";
  const prefillSupplier = prefill ? (latestById.get(prefill)?.supplierId ?? "") : "";

  return (
    <>
      <PageHeader
        title="Stock in"
        description="Record what arrived, batch by batch, so expiry can be tracked."
      />

      {options.length === 0 ? (
        <EmptyState title="Add a medicine first" icon={<Pill />}>
          <Link href="/inventory" className="link underline">
            Go to Inventory
          </Link>
        </EmptyState>
      ) : (
        <>
          <PurchaseForm
            key={prefill || "blank"}
            medicines={options}
            suppliers={suppliers.map((s) => ({ id: s.id, name: s.name }))}
            minExpiry={toDateInput(todayIn(timezone))}
            initialMedicineId={prefill}
            initialSupplierId={
              suppliers.some((s) => s.id === prefillSupplier) ? prefillSupplier : ""
            }
          />
          <p className="mt-3 text-sm text-slate-500">
            Medicine not listed?{" "}
            <Link href="/inventory" className="link underline">
              Add it in Inventory
            </Link>
            .
          </p>
        </>
      )}

      <div className="mt-8">
        <SectionHeader title="Recent stock-ins" />
      </div>
      {purchases.length === 0 ? (
        <EmptyState title="Nothing received yet" icon={<Package />} />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Received</th>
                <th>Supplier</th>
                <th>Invoice</th>
                <th>Items</th>
                <th>By</th>
                {isOwner && <th className="num">Total cost</th>}
              </tr>
            </thead>
            <tbody>
              {purchases.map((p) => (
                <tr key={p.id}>
                  <td className="whitespace-nowrap">{formatDateTime(p.createdAt, timezone)}</td>
                  <td>{p.supplierName ?? "—"}</td>
                  <td>{p.invoiceNo ?? "—"}</td>
                  <td>
                    <details>
                      <summary className="link cursor-pointer rounded-sm py-1 whitespace-nowrap">
                        {p.lines.length} {p.lines.length === 1 ? "line" : "lines"}
                      </summary>
                      <ul className="mt-2 min-w-56 space-y-1 border-l-2 border-teal-200 pl-3 text-xs text-slate-600">
                        {p.lines.map((l, i) => (
                          <li key={i}>
                            {l.medicineName} · {l.batchNo} · {l.quantity} · expires{" "}
                            {formatDate(l.expiryDate)}
                          </li>
                        ))}
                      </ul>
                    </details>
                  </td>
                  <td>{p.createdByName}</td>
                  {isOwner && (
                    <td className="num font-semibold">{formatMoney(p.totalCost, currency)}</td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
