import type { Metadata } from "next";
import Link from "next/link";
import { Types } from "mongoose";
import { Package, Pill } from "lucide-react";
import { EmptyState, PageHeader, SectionHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { formatDate, formatDateTime, formatMoney, todayIn, toDateInput } from "@/lib/format";
import { Batch, Medicine, Purchase, Supplier } from "@/models";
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
    Medicine.find({ pharmacyId }).sort({ name: 1 }).lean(),
    Supplier.find({ pharmacyId }).sort({ name: 1 }).lean(),
    // the last stock-in line of each medicine, to prefill prices and supplier
    Purchase.aggregate<{
      _id: Types.ObjectId;
      costPrice: number;
      sellPrice: number;
      supplierId?: Types.ObjectId;
    }>([
      { $match: { pharmacyId: new Types.ObjectId(pharmacyId) } },
      { $sort: { createdAt: -1 } },
      { $unwind: "$lines" },
      {
        $group: {
          _id: "$lines.medicineId",
          costPrice: { $first: "$lines.costPrice" },
          sellPrice: { $first: "$lines.sellPrice" },
          supplierId: { $first: "$supplierId" },
        },
      },
    ]),
    Purchase.find({ pharmacyId }).sort({ createdAt: -1 }).limit(20).lean(),
    Batch.find({ pharmacyId }).sort({ createdAt: 1 }).lean(),
  ]);

  const latestById = new Map<string, { costPrice: number; sellPrice: number; supplierId?: Types.ObjectId }>([
    ...newestBatches.map((b) => [String(b.medicineId), b] as const),
    ...latest.map((l) => [String(l._id), l] as const),
  ]);
  const options: MedicineOption[] = medicines.map((m) => {
    const last = latestById.get(String(m._id));
    return {
      id: String(m._id),
      name: m.name,
      unit: m.unit,
      lastSell: last ? (last.sellPrice / 100).toFixed(2) : undefined,
      lastCost: last && isOwner ? (last.costPrice / 100).toFixed(2) : undefined,
    };
  });

  const prefill =
    typeof medicine === "string" && options.some((o) => o.id === medicine) ? medicine : "";
  const prefillSupplier = prefill ? String(latestById.get(prefill)?.supplierId ?? "") : "";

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
            suppliers={suppliers.map((s) => ({ id: String(s._id), name: s.name }))}
            minExpiry={toDateInput(todayIn(timezone))}
            initialMedicineId={prefill}
            initialSupplierId={
              suppliers.some((s) => String(s._id) === prefillSupplier) ? prefillSupplier : ""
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
                <tr key={String(p._id)}>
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
