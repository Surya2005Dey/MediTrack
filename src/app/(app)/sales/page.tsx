import type { Metadata } from "next";
import Link from "next/link";
import { PackageSearch, Pill, Receipt } from "lucide-react";
import { EmptyState, PageHeader, SectionHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { daysBetween, formatDate, formatDateTime, formatMoney, todayIn } from "@/lib/format";
import { Batch, Medicine, Sale } from "@/models";
import { Counter, type CounterMedicine } from "./counter";

export const metadata: Metadata = { title: "Sell" };

export default async function SalesPage() {
  const user = await requireUser();
  const { pharmacyId } = user;
  const { currency, timezone } = user.pharmacy;
  const today = todayIn(timezone);

  const [medicines, batches, recent] = await Promise.all([
    Medicine.find({ pharmacyId }).sort({ name: 1 }).select("name genericName unit shelf").lean(),
    // cost price is deliberately not selected: this data goes to the browser
    Batch.find({ pharmacyId, quantity: { $gt: 0 }, expiryDate: { $gte: today } })
      .sort({ expiryDate: 1, createdAt: 1 })
      .select("medicineId batchNo expiryDate quantity sellPrice")
      .lean(),
    Sale.find({ pharmacyId })
      .sort({ createdAt: -1 })
      .limit(15)
      .select("billNo customerName totalAmount createdByName createdAt")
      .lean(),
  ]);

  const byMedicine = Map.groupBy(batches, (b) => String(b.medicineId));
  const counterMedicines: CounterMedicine[] = medicines.map((m) => {
    const own = byMedicine.get(String(m._id)) ?? [];
    return {
      id: String(m._id),
      name: m.name,
      genericName: m.genericName,
      unit: m.unit,
      shelf: m.shelf,
      available: own.reduce((n, b) => n + b.quantity, 0),
      batches: own.map((b) => ({
        batchId: String(b._id),
        batchNo: b.batchNo,
        expiry: formatDate(b.expiryDate),
        daysToExpiry: daysBetween(today, b.expiryDate),
        quantity: b.quantity,
        sellPrice: b.sellPrice,
      })),
    };
  });

  return (
    <>
      <PageHeader
        title="Sell"
        description="The earliest-expiry batch is picked for you. Expired stock is never offered."
        actions={
          <Link href="/sales/recall" className="btn-secondary">
            <PackageSearch className="size-4" aria-hidden />
            Batch recall
          </Link>
        }
      />

      {medicines.length === 0 ? (
        <EmptyState title="No medicines yet" icon={<Pill />}>
          <Link href="/inventory" className="link underline">
            Add your first medicine
          </Link>{" "}
          and receive stock before selling.
        </EmptyState>
      ) : (
        <Counter medicines={counterMedicines} currency={currency} />
      )}

      <div className="mt-8">
        <SectionHeader title="Recent bills" />
      </div>
      {recent.length === 0 ? (
        <EmptyState title="No sales yet" icon={<Receipt />} />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Bill</th>
                <th>When</th>
                <th>Customer</th>
                <th>Sold by</th>
                <th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {recent.map((s) => (
                <tr key={String(s._id)}>
                  <td>
                    <Link href={`/sales/${s._id}`} className="link underline">
                      #{s.billNo}
                    </Link>
                  </td>
                  <td className="whitespace-nowrap">{formatDateTime(s.createdAt, timezone)}</td>
                  <td>{s.customerName ?? "Walk-in"}</td>
                  <td>{s.createdByName}</td>
                  <td className="num font-semibold">{formatMoney(s.totalAmount, currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
