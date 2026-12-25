import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, desc, eq, inArray, or } from "drizzle-orm";
import {
  ArrowLeft,
  Package,
  PackageSearch,
  Receipt,
  Search,
  SearchX,
  ShoppingCart,
} from "lucide-react";
import { EmptyState, PageHeader, SectionHeader, Stat } from "@/components/ui";
import {
  adjustments,
  batches as batchRows,
  medicines as medicineRows,
  purchaseLines,
  purchases as purchaseRows,
  saleLines,
  sales as saleRows,
} from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatDate, formatDateTime, todayIn, units } from "@/lib/format";

export const metadata: Metadata = { title: "Batch recall" };

const REASONS = {
  supplier_return: "Returned to supplier",
  expired: "Written off: expired",
  damaged: "Written off: damaged",
  count_correction: "Count correction",
};

export default async function RecallPage({
  searchParams,
}: {
  searchParams: Promise<{ batch?: string | string[] }>;
}) {
  const user = await requireUser();
  const raw = (await searchParams).batch;
  const batchNo = typeof raw === "string" ? raw.trim().toUpperCase().slice(0, 40) : "";

  return (
    <>
      <PageHeader
        title="Batch recall"
        description="Find what is still on the shelf and every bill that sold a batch."
        actions={
          <Link href="/sales" className="btn-secondary">
            <ArrowLeft className="size-4" aria-hidden />
            Back to counter
          </Link>
        }
      />

      <form method="get" className="card mb-6 flex flex-wrap items-end gap-3 p-4 sm:p-5">
        <label className="min-w-48 flex-1">
          <span className="label">Batch number</span>
          <input
            className="input min-h-12 font-mono text-lg uppercase sm:text-lg"
            name="batch"
            defaultValue={batchNo}
            key={batchNo}
            required
            maxLength={40}
            autoFocus
            autoComplete="off"
          />
        </label>
        <button className="btn btn-lg w-full sm:w-auto">
          <Search className="size-4" aria-hidden />
          Trace batch
        </button>
      </form>

      {batchNo && (
        <Trace
          pharmacyId={user.pharmacyId}
          batchNo={batchNo}
          timezone={user.pharmacy.timezone}
        />
      )}
    </>
  );
}

/* No cost prices or values are selected here: staff use this screen too. */
async function Trace({
  pharmacyId,
  batchNo,
  timezone,
}: {
  pharmacyId: string;
  batchNo: string;
  timezone: string;
}) {
  const thisBatch = and(eq(batchRows.pharmacyId, pharmacyId), eq(batchRows.batchNo, batchNo));
  // Also by the batch itself: records made before its number was corrected hold the old one.
  const fromBatch = (table: typeof saleLines | typeof purchaseLines | typeof adjustments) =>
    and(
      eq(table.pharmacyId, pharmacyId),
      or(
        eq(table.batchNo, batchNo),
        inArray(table.batchId, db().select({ id: batchRows.id }).from(batchRows).where(thisBatch)),
      ),
    );

  const [batches, soldLines, receivedLines, removals] = await Promise.all([
    db()
      .select({
        id: batchRows.id,
        medicineId: batchRows.medicineId,
        expiryDate: batchRows.expiryDate,
        quantity: batchRows.quantity,
      })
      .from(batchRows)
      .where(thisBatch),
    db()
      .select({
        id: saleRows.id,
        billNo: saleRows.billNo,
        customerName: saleRows.customerName,
        createdByName: saleRows.createdByName,
        createdAt: saleRows.createdAt,
        medicineName: saleLines.medicineName,
        quantity: saleLines.quantity,
      })
      .from(saleLines)
      .innerJoin(saleRows, eq(saleRows.id, saleLines.saleId))
      .where(fromBatch(saleLines))
      .orderBy(desc(saleRows.createdAt), asc(saleLines.lineNo)),
    db()
      .select({
        id: purchaseRows.id,
        supplierName: purchaseRows.supplierName,
        invoiceNo: purchaseRows.invoiceNo,
        createdAt: purchaseRows.createdAt,
        medicineName: purchaseLines.medicineName,
        quantity: purchaseLines.quantity,
      })
      .from(purchaseLines)
      .innerJoin(purchaseRows, eq(purchaseRows.id, purchaseLines.purchaseId))
      .where(fromBatch(purchaseLines))
      .orderBy(desc(purchaseRows.createdAt), asc(purchaseLines.lineNo)),
    db()
      .select({
        id: adjustments.id,
        medicineName: adjustments.medicineName,
        reason: adjustments.reason,
        quantity: adjustments.quantity,
        createdByName: adjustments.createdByName,
        createdAt: adjustments.createdAt,
      })
      .from(adjustments)
      .where(fromBatch(adjustments))
      .orderBy(desc(adjustments.createdAt)),
  ]);

  if (!batches.length && !soldLines.length) {
    return (
      <EmptyState title={`No batch “${batchNo}” found`} icon={<SearchX />}>
        Check the number printed on the pack.
      </EmptyState>
    );
  }

  const medicines = batches.length
    ? await db()
        .select({
          id: medicineRows.id,
          name: medicineRows.name,
          unit: medicineRows.unit,
          shelf: medicineRows.shelf,
        })
        .from(medicineRows)
        .where(
          and(
            eq(medicineRows.pharmacyId, pharmacyId),
            inArray(medicineRows.id, batches.map((b) => b.medicineId)),
          ),
        )
    : [];
  const medicineById = new Map(medicines.map((m) => [m.id, m]));
  const today = todayIn(timezone);

  // one row per bill or delivery, however many of its lines came from this batch
  const perRecord = <T extends { id: string; medicineName: string; quantity: number }>(rows: T[]) =>
    [...Map.groupBy(rows, (r) => r.id).values()].map((lines) => ({
      ...lines[0],
      medicines: [...new Set(lines.map((l) => l.medicineName))].join(", "),
      units: lines.reduce((n, l) => n + l.quantity, 0),
    }));
  const bills = perRecord(soldLines);
  const purchases = perRecord(receivedLines);
  const remaining = batches.reduce((n, b) => n + b.quantity, 0);
  const sold = bills.reduce((n, b) => n + b.units, 0);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat
          label="Still in stock"
          value={remaining}
          tone={remaining > 0 ? "red" : "green"}
          hint={remaining > 0 ? "Pull these from the shelf" : "Nothing left on the shelf"}
          icon={<Package />}
        />
        <Stat label="Units sold" value={sold} icon={<ShoppingCart />} />
        <Stat label="Bills affected" value={bills.length} icon={<Receipt />} />
      </div>

      {batches.length > 0 && (
        <section>
          <SectionHeader title="On the shelf" />
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Medicine</th>
                  <th>Shelf</th>
                  <th>Expiry</th>
                  <th className="num">Units left</th>
                </tr>
              </thead>
              <tbody>
                {batches.map((b) => {
                  const medicine = medicineById.get(b.medicineId);
                  return (
                    <tr key={b.id}>
                      <td className="font-medium">{medicine?.name ?? "Unknown"}</td>
                      <td>{medicine?.shelf || "-"}</td>
                      <td className="whitespace-nowrap">
                        {formatDate(b.expiryDate)}{" "}
                        {b.expiryDate < today && <span className="badge-red">Expired</span>}
                      </td>
                      <td className="num font-semibold whitespace-nowrap">
                        {units(b.quantity, medicine?.unit ?? "unit")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section>
        <SectionHeader title="Bills that sold this batch" />
        {bills.length === 0 ? (
          <EmptyState title="Not sold on any bill" icon={<PackageSearch />} />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Bill</th>
                  <th>When</th>
                  <th>Customer</th>
                  <th>Medicine</th>
                  <th>Sold by</th>
                  <th className="num">Units</th>
                </tr>
              </thead>
              <tbody>
                {bills.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <Link href={`/sales/${s.id}`} className="link underline">
                        #{s.billNo}
                      </Link>
                    </td>
                    <td className="whitespace-nowrap">{formatDateTime(s.createdAt, timezone)}</td>
                    <td>{s.customerName ?? "Walk-in"}</td>
                    <td>{s.medicines}</td>
                    <td>{s.createdByName}</td>
                    <td className="num font-medium">{s.units}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {(purchases.length > 0 || removals.length > 0) && (
        <section>
          <SectionHeader title="Received and removed" />
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>What happened</th>
                  <th>Medicine</th>
                  <th className="num">Units</th>
                </tr>
              </thead>
              <tbody>
                {purchases.map((p) => (
                  <tr key={p.id}>
                    <td className="whitespace-nowrap">{formatDateTime(p.createdAt, timezone)}</td>
                    <td>
                      Received from {p.supplierName ?? "unnamed supplier"}
                      {p.invoiceNo ? `, invoice ${p.invoiceNo}` : ""}
                    </td>
                    <td>{p.medicines}</td>
                    <td className="num">{p.units}</td>
                  </tr>
                ))}
                {removals.map((a) => (
                  <tr key={a.id}>
                    <td className="whitespace-nowrap">{formatDateTime(a.createdAt, timezone)}</td>
                    <td>
                      {REASONS[a.reason]} by {a.createdByName}
                    </td>
                    <td>{a.medicineName}</td>
                    <td className="num">-{a.quantity}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
