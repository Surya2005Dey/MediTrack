/*
 * Builds report tables. Output format (CSV or PDF) is decided by the caller.
 * Owner-only data: the caller must check the role. pharmacyId comes from the session.
 */
import { and, asc, eq, gte, lt } from "drizzle-orm";
import { withPurchaseLines, withSaleLines } from "@/db/lines";
import { adjustments as adjustmentRows, purchases as purchaseRows, sales as saleRows, type AdjustmentReason } from "@/db/schema";
import { db } from "@/lib/db";
import { addDays, formatDate, parseDateOnly, toDateInput, todayIn } from "@/lib/format";
import { getInsights } from "@/services/insights";

export const REPORTS = {
  stock: { title: "Stock report", description: "Every batch on the shelf with its value.", ranged: false },
  expiry: {
    title: "Expiry risk report",
    description: "Expired, expiring and predicted-unsold batches.",
    ranged: false,
  },
  "low-stock": {
    title: "Low stock report",
    description: "Medicines to reorder, with suggested quantities.",
    ranged: false,
  },
  sales: { title: "Sales report", description: "Every item sold, with cost and margin.", ranged: true },
  purchases: { title: "Purchase report", description: "Stock received from suppliers.", ranged: true },
  losses: {
    title: "Returns and losses report",
    description: "Supplier returns, write-offs and count corrections.",
    ranged: true,
  },
} as const;

export type ReportType = keyof typeof REPORTS;

export function isReportType(value: string): value is ReportType {
  return Object.hasOwn(REPORTS, value);
}

export type Money = { money: number }; // minor units
export type Cell = string | number | Money;

export interface Report {
  columns: string[];
  rows: Cell[][];
  summary: [string, Cell][];
}

/** Indexes of the columns that hold only numbers or money, shown aligned to the right. */
export function numericColumns({ columns, rows }: Report): number[] {
  return columns.flatMap((_, i) =>
    rows.length && rows.every((row) => typeof row[i] !== "string") ? [i] : [],
  );
}

export interface DateRange {
  from: string; // yyyy-mm-dd, inclusive, pharmacy's calendar
  to: string;
}

const money = (value: number): Money => ({ money: value });

export function defaultRange(timeZone: string): DateRange {
  const today = todayIn(timeZone);
  return { from: toDateInput(addDays(today, -29)), to: toDateInput(today) };
}

/** Returns an error message, or null if the range is usable. */
export function rangeError(range: DateRange): string | null {
  for (const value of [range.from, range.to]) {
    const date = parseDateOnly(value);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(date.getTime()) || toDateInput(date) !== value)
      return "Dates must be valid and written as yyyy-mm-dd.";
  }
  if (range.from > range.to) return "The start date is after the end date.";
  if (parseDateOnly(range.to).getTime() - parseDateOnly(range.from).getTime() > 366 * 86_400_000)
    return "Choose a range of one year or less.";
  return null;
}

/** The instant at which a calendar day begins in the given timezone. */
export function startOfDayIn(ymd: string, timeZone: string): Date {
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const offset = (at: number) => {
    const p = Object.fromEntries(format.formatToParts(new Date(at)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - at;
  };
  const wall = parseDateOnly(ymd).getTime();
  return new Date(wall - offset(wall - offset(wall)));
}

export async function buildReport(
  type: ReportType,
  pharmacy: { pharmacyId: string; timezone: string; expiryAlertDays: number },
  range: DateRange,
): Promise<Report> {
  const { pharmacyId } = pharmacy;
  const from = startOfDayIn(range.from, pharmacy.timezone);
  const until = startOfDayIn(toDateInput(addDays(parseDateOnly(range.to), 1)), pharmacy.timezone);
  const inRange = (table: typeof saleRows | typeof purchaseRows | typeof adjustmentRows) =>
    and(eq(table.pharmacyId, pharmacyId), gte(table.createdAt, from), lt(table.createdAt, until));
  const day = (date: Date) => toDateInput(todayIn(pharmacy.timezone, date));

  switch (type) {
    case "stock": {
      const { medicines } = await getInsights(pharmacy.pharmacyId);
      let value = 0;
      let expired = 0;
      const rows: Cell[][] = medicines.flatMap((m) =>
        m.batches.map((b) => {
          if (b.expired) expired += b.quantity * b.costPrice;
          else value += b.quantity * b.costPrice;
          return [
            m.name,
            m.genericName ?? "",
            m.shelf ?? "",
            b.batchNo,
            formatDate(b.expiryDate),
            b.quantity,
            money(b.costPrice),
            money(b.sellPrice),
            money(b.quantity * b.costPrice),
            b.expired ? "Expired" : "Sellable",
          ];
        }),
      );
      return {
        columns: ["Medicine", "Generic", "Shelf", "Batch", "Expiry", "Qty", "Cost price", "Sell price", "Value at cost", "Status"],
        rows,
        summary: [
          ["Sellable stock at cost", money(value)],
          ["Expired stock at cost", money(expired)],
        ],
      };
    }

    case "expiry": {
      const { medicines } = await getInsights(pharmacy.pharmacyId);
      let atRisk = 0;
      let expired = 0;
      const items = medicines
        .flatMap((m) => m.batches.map((b) => ({ m, b })))
        .filter(({ b }) => b.expired || b.atRiskQty > 0 || b.daysToExpiry <= pharmacy.expiryAlertDays)
        .sort((x, y) => x.b.expiryDate.getTime() - y.b.expiryDate.getTime());
      const rows: Cell[][] = items.map(({ m, b }) => {
        if (b.expired) expired += b.atRiskValue;
        else atRisk += b.atRiskValue;
        return [
          m.name,
          b.batchNo,
          b.supplierName ?? "",
          formatDate(b.expiryDate),
          b.daysToExpiry,
          b.quantity,
          b.atRiskQty,
          money(b.atRiskValue),
          b.returnBy && !b.expired
            ? `${formatDate(b.returnBy)}${b.daysToReturn! < 0 ? " (passed)" : ""}`
            : "",
          b.expired ? "Expired" : b.atRiskQty > 0 ? "At risk" : "Expiring soon",
        ];
      });
      return {
        columns: ["Medicine", "Batch", "Supplier", "Expiry", "Days left", "Qty", "Predicted unsold", "Value at risk", "Return by", "Status"],
        rows,
        summary: [
          ["Money at risk", money(atRisk)],
          ["Already expired", money(expired)],
        ],
      };
    }

    case "low-stock": {
      const { medicines } = await getInsights(pharmacy.pharmacyId);
      const low = medicines.filter((m) => m.lowStock);
      return {
        columns: ["Medicine", "Unit", "In stock", "Usable", "Reorder point", "Daily sales", "Days of stock", "Suggested order"],
        rows: low.map((m) => [
          m.name,
          m.unit,
          m.stock,
          m.usable,
          m.reorderPoint,
          Math.round(m.dailySales * 10) / 10,
          m.daysOfStock ?? "No sales",
          m.suggestedOrder,
        ]),
        summary: [["Medicines to reorder", low.length]],
      };
    }

    case "sales": {
      const sales = await withSaleLines(
        pharmacyId,
        await db().select().from(saleRows).where(inRange(saleRows)).orderBy(asc(saleRows.createdAt)),
      );
      let revenue = 0;
      let cost = 0;
      const rows: Cell[][] = sales.flatMap((s) =>
        s.lines.map((l) => {
          const amount = l.quantity * l.sellPrice;
          const lineCost = l.quantity * l.costPrice;
          revenue += amount;
          cost += lineCost;
          return [
            day(s.createdAt),
            s.billNo,
            l.medicineName,
            l.batchNo,
            l.quantity,
            money(l.sellPrice),
            money(amount),
            money(lineCost),
            money(amount - lineCost),
            s.createdByName,
            s.customerName ?? "",
          ];
        }),
      );
      return {
        columns: ["Date", "Bill", "Medicine", "Batch", "Qty", "Price", "Amount", "Cost", "Margin", "Sold by", "Customer"],
        rows,
        summary: [
          ["Bills", sales.length],
          ["Sales", money(revenue)],
          ["Cost of goods", money(cost)],
          ["Gross margin", money(revenue - cost)],
        ],
      };
    }

    case "purchases": {
      const purchases = await withPurchaseLines(
        pharmacyId,
        await db()
          .select()
          .from(purchaseRows)
          .where(inRange(purchaseRows))
          .orderBy(asc(purchaseRows.createdAt)),
      );
      let total = 0;
      const rows: Cell[][] = purchases.flatMap((p) =>
        p.lines.map((l) => {
          total += l.quantity * l.costPrice;
          return [
            day(p.createdAt),
            p.invoiceNo ?? "",
            p.supplierName ?? "",
            l.medicineName,
            l.batchNo,
            formatDate(l.expiryDate),
            l.quantity,
            money(l.costPrice),
            money(l.quantity * l.costPrice),
            p.createdByName,
          ];
        }),
      );
      return {
        columns: ["Date", "Invoice", "Supplier", "Medicine", "Batch", "Expiry", "Qty", "Cost price", "Total", "Received by"],
        rows,
        summary: [
          ["Deliveries", purchases.length],
          ["Total purchased", money(total)],
        ],
      };
    }

    case "losses": {
      const adjustments = await db()
        .select()
        .from(adjustmentRows)
        .where(inRange(adjustmentRows))
        .orderBy(asc(adjustmentRows.createdAt));
      const totals: Record<AdjustmentReason, number> = {
        supplier_return: 0,
        expired: 0,
        damaged: 0,
        count_correction: 0,
      };
      const labels: Record<AdjustmentReason, string> = {
        supplier_return: "Returned to supplier",
        expired: "Expired",
        damaged: "Damaged",
        count_correction: "Count correction",
      };
      const rows: Cell[][] = adjustments.map((a) => {
        totals[a.reason] += a.value;
        return [
          day(a.createdAt),
          a.medicineName,
          a.batchNo,
          labels[a.reason],
          a.quantity,
          money(a.value),
          a.note ?? "",
          a.createdByName,
        ];
      });
      return {
        columns: ["Date", "Medicine", "Batch", "Reason", "Qty", "Value at cost", "Note", "By"],
        rows,
        summary: [
          ["Lost to expiry", money(totals.expired)],
          ["Damaged", money(totals.damaged)],
          ["Returned to supplier", money(totals.supplier_return)],
          ["Count corrections", money(totals.count_correction)],
        ],
      };
    }
  }
}
