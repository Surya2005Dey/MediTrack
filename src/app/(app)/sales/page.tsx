import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, desc, eq, gt, gte } from "drizzle-orm";
import { PackageSearch, Pill, Receipt } from "lucide-react";
import { EmptyState, PageHeader, SectionHeader } from "@/components/ui";
import { batches as batchRows, medicines as medicineRows, sales } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { daysBetween, formatDate, formatDateTime, formatMoney, todayIn } from "@/lib/format";
import { Counter, type CounterMedicine } from "./counter";

export const metadata: Metadata = { title: "Sell" };

export default async function SalesPage() {
  const user = await requireUser();
  const { pharmacyId } = user;
  const { currency, timezone } = user.pharmacy;
  const today = todayIn(timezone);

  const [medicines, batches, recent] = await Promise.all([
    db()
      .select({
        id: medicineRows.id,
        name: medicineRows.name,
        genericName: medicineRows.genericName,
        unit: medicineRows.unit,
        shelf: medicineRows.shelf,
      })
      .from(medicineRows)
      .where(eq(medicineRows.pharmacyId, pharmacyId))
      .orderBy(asc(medicineRows.name)),
    // cost price is deliberately not selected: this data goes to the browser
    db()
      .select({
        id: batchRows.id,
        medicineId: batchRows.medicineId,
        batchNo: batchRows.batchNo,
        expiryDate: batchRows.expiryDate,
        quantity: batchRows.quantity,
        sellPrice: batchRows.sellPrice,
      })
      .from(batchRows)
      .where(
        and(
          eq(batchRows.pharmacyId, pharmacyId),
          gt(batchRows.quantity, 0),
          gte(batchRows.expiryDate, today),
        ),
      )
      .orderBy(asc(batchRows.expiryDate), asc(batchRows.createdAt), asc(batchRows.id)),
    db()
      .select({
        id: sales.id,
        billNo: sales.billNo,
        customerName: sales.customerName,
        totalAmount: sales.totalAmount,
        createdByName: sales.createdByName,
        createdAt: sales.createdAt,
      })
      .from(sales)
      .where(eq(sales.pharmacyId, pharmacyId))
      .orderBy(desc(sales.createdAt))
      .limit(15),
  ]);

  const byMedicine = Map.groupBy(batches, (b) => b.medicineId);
  const counterMedicines: CounterMedicine[] = medicines.map((m) => {
    const own = byMedicine.get(m.id) ?? [];
    return {
      id: m.id,
      name: m.name,
      genericName: m.genericName ?? undefined,
      unit: m.unit,
      shelf: m.shelf ?? undefined,
      available: own.reduce((n, b) => n + b.quantity, 0),
      batches: own.map((b) => ({
        batchId: b.id,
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
                <tr key={s.id}>
                  <td>
                    <Link href={`/sales/${s.id}`} className="link underline">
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
