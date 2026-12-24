import type { Metadata } from "next";
import Link from "next/link";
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
import { requireUser } from "@/lib/auth";
import { formatDate, formatDateTime, todayIn, units } from "@/lib/format";
import { Adjustment, Batch, Medicine, Purchase, Sale } from "@/models";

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
  const [batches, sales, purchases, removals] = await Promise.all([
    Batch.find({ pharmacyId, batchNo }).select("medicineId batchNo expiryDate quantity").lean(),
    Sale.find({ pharmacyId, "lines.batchNo": batchNo })
      .sort({ createdAt: -1 })
      .select(
        "billNo customerName createdByName createdAt lines.batchNo lines.medicineName lines.quantity",
      )
      .lean(),
    Purchase.find({ pharmacyId, "lines.batchNo": batchNo })
      .sort({ createdAt: -1 })
      .select(
        "supplierName invoiceNo createdAt lines.batchNo lines.medicineName lines.quantity",
      )
      .lean(),
    Adjustment.find({ pharmacyId, batchNo })
      .sort({ createdAt: -1 })
      .select("medicineName reason quantity createdByName createdAt")
      .lean(),
  ]);

  if (!batches.length && !sales.length) {
    return (
      <EmptyState title={`No batch “${batchNo}” found`} icon={<SearchX />}>
        Check the number printed on the pack.
      </EmptyState>
    );
  }

  const medicines = await Medicine.find({
    pharmacyId,
    _id: { $in: batches.map((b) => b.medicineId) },
  })
    .select("name unit shelf")
    .lean();
  const medicineById = new Map(medicines.map((m) => [String(m._id), m]));
  const today = todayIn(timezone);

  const bills = sales.map((s) => {
    const lines = s.lines.filter((l) => l.batchNo === batchNo);
    return {
      ...s,
      medicines: [...new Set(lines.map((l) => l.medicineName))].join(", "),
      units: lines.reduce((n, l) => n + l.quantity, 0),
    };
  });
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
                  const medicine = medicineById.get(String(b.medicineId));
                  return (
                    <tr key={String(b._id)}>
                      <td className="font-medium">{medicine?.name ?? "Unknown"}</td>
                      <td>{medicine?.shelf ?? "-"}</td>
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
                  <tr key={String(s._id)}>
                    <td>
                      <Link href={`/sales/${s._id}`} className="link underline">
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
                {purchases.map((p) => {
                  const lines = p.lines.filter((l) => l.batchNo === batchNo);
                  return (
                    <tr key={String(p._id)}>
                      <td className="whitespace-nowrap">{formatDateTime(p.createdAt, timezone)}</td>
                      <td>
                        Received from {p.supplierName ?? "unnamed supplier"}
                        {p.invoiceNo ? `, invoice ${p.invoiceNo}` : ""}
                      </td>
                      <td>{[...new Set(lines.map((l) => l.medicineName))].join(", ")}</td>
                      <td className="num">{lines.reduce((n, l) => n + l.quantity, 0)}</td>
                    </tr>
                  );
                })}
                {removals.map((a) => (
                  <tr key={String(a._id)}>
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
