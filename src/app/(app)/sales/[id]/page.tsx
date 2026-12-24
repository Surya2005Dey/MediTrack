import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { Plus } from "lucide-react";
import { pharmacies, saleLines, sales } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import { isId } from "@/lib/ids";
import { PrintButton } from "./print-button";

export const metadata: Metadata = { title: "Bill" };

export default async function BillPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!isId(id)) notFound();

  // staff print bills too, so cost prices are not read here at all
  const [[bill], lines, [pharmacy]] = await Promise.all([
    db()
      .select({
        billNo: sales.billNo,
        customerName: sales.customerName,
        totalAmount: sales.totalAmount,
        createdByName: sales.createdByName,
        createdAt: sales.createdAt,
      })
      .from(sales)
      .where(and(eq(sales.id, id), eq(sales.pharmacyId, user.pharmacyId))),
    db()
      .select({
        batchId: saleLines.batchId,
        medicineName: saleLines.medicineName,
        batchNo: saleLines.batchNo,
        expiryDate: saleLines.expiryDate,
        quantity: saleLines.quantity,
        sellPrice: saleLines.sellPrice,
      })
      .from(saleLines)
      .where(and(eq(saleLines.saleId, id), eq(saleLines.pharmacyId, user.pharmacyId)))
      .orderBy(asc(saleLines.lineNo)),
    db()
      .select({ name: pharmacies.name, address: pharmacies.address, phone: pharmacies.phone })
      .from(pharmacies)
      .where(eq(pharmacies.id, user.pharmacyId)),
  ]);
  if (!bill || !pharmacy) notFound();
  const sale = { ...bill, lines };

  const { currency, timezone } = user.pharmacy;

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-4 flex flex-wrap justify-between gap-2 print:hidden">
        <Link href="/sales" className="btn-secondary">
          <Plus className="size-4" aria-hidden />
          New sale
        </Link>
        <PrintButton />
      </div>

      <article className="card p-4 wrap-break-word sm:p-8 print:border-0 print:p-0 print:shadow-none">
        <header className="border-b-2 border-slate-900 pb-4 text-center">
          <h1 className="text-2xl font-bold tracking-tight">{pharmacy.name}</h1>
          {pharmacy.address && <p className="text-sm whitespace-pre-line text-slate-500">{pharmacy.address}</p>}
          {pharmacy.phone && <p className="text-sm text-slate-500">Phone: {pharmacy.phone}</p>}
        </header>

        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 py-4 text-sm">
          <div>
            <dt className="text-slate-500">Bill number</dt>
            <dd className="text-base font-bold tabular-nums">#{sale.billNo}</dd>
          </div>
          <div className="text-right">
            <dt className="text-slate-500">Date</dt>
            <dd className="font-medium">{formatDateTime(sale.createdAt, timezone)}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Customer</dt>
            <dd className="font-medium">{sale.customerName ?? "Walk-in"}</dd>
          </div>
          <div className="text-right">
            <dt className="text-slate-500">Served by</dt>
            <dd className="font-medium">{sale.createdByName}</dd>
          </div>
        </dl>

        <div className="overflow-x-auto border-t border-slate-200 print:overflow-visible">
          <table className="table max-sm:text-xs [&_td]:px-1 [&_td]:align-top [&_th]:bg-transparent [&_th]:px-1 max-sm:[&_th]:tracking-normal max-sm:[&_th]:whitespace-normal [&_td.num]:whitespace-nowrap sm:[&_td]:px-3 sm:[&_th]:px-3 [&_td:first-child]:pl-0 [&_td:last-child]:pr-0 [&_th:first-child]:pl-0 [&_th:last-child]:pr-0 [&_tr]:break-inside-avoid print:[&_th]:whitespace-normal">
            <thead>
              <tr>
                <th>Medicine</th>
                <th>Batch / expiry</th>
                <th className="num">Qty</th>
                <th className="num">Rate</th>
                <th className="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              {sale.lines.map((l) => (
                <tr key={l.batchId}>
                  <td className="font-medium">{l.medicineName}</td>
                  <td>
                    {l.batchNo}
                    <span className="block text-xs text-slate-500 sm:whitespace-nowrap">
                      {formatDate(l.expiryDate)}
                    </span>
                  </td>
                  <td className="num">{l.quantity}</td>
                  <td className="num">{formatMoney(l.sellPrice, currency)}</td>
                  <td className="num">{formatMoney(l.quantity * l.sellPrice, currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="flex break-inside-avoid flex-wrap items-baseline justify-between gap-2 border-t-2 border-slate-900 pt-3 text-lg font-semibold">
          <span>Total</span>
          <span className="text-2xl font-bold tabular-nums">
            {formatMoney(sale.totalAmount, currency)}
          </span>
        </p>
      </article>
    </div>
  );
}
