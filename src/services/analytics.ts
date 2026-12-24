/* Owner-only figures: they include cost and profit. Money is in minor units. */
import { and, asc, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { adjustments as adjustmentRows, saleLines, sales as saleRows } from "@/db/schema";
import { db } from "@/lib/db";
import { addDays, todayIn, toDateInput } from "@/lib/format";
import type { Insights } from "@/services/insights";

export const SALES_DAYS = 30;
export const LOSS_MONTHS = 6;

export interface DailySales {
  label: string; // "05 Dec"
  sales: number;
  profit: number;
}
export interface ExpiryBucket {
  label: string;
  value: number; // stock at cost
  expired: boolean;
}
export interface MonthlyLoss {
  label: string; // "Dec 26"
  writtenOff: number; // expired + damaged, at cost
  returned: number; // sent back to suppliers, at cost
}
export interface TopSeller {
  name: string;
  units: number;
  revenue: number;
}

const dayLabel = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  timeZone: "UTC",
});
const monthLabel = new Intl.DateTimeFormat("en-GB", {
  month: "short",
  year: "2-digit",
  timeZone: "UTC",
});

export function expiryBuckets(insights: Insights): ExpiryBucket[] {
  const buckets = [
    { label: "Expired", max: -1, value: 0, expired: true },
    { label: "0–30 days", max: 30, value: 0, expired: false },
    { label: "31–90 days", max: 90, value: 0, expired: false },
    { label: "91–180 days", max: 180, value: 0, expired: false },
    { label: "180+ days", max: Infinity, value: 0, expired: false },
  ];
  for (const m of insights.medicines) {
    for (const b of m.batches) {
      const bucket = buckets.find((x) => b.daysToExpiry <= x.max)!;
      bucket.value += b.quantity * b.costPrice;
    }
  }
  return buckets.map(({ label, value, expired }) => ({ label, value, expired }));
}

export async function getAnalytics(pharmacyId: string, timeZone: string) {
  const today = todayIn(timeZone);

  const firstDay = addDays(today, -(SALES_DAYS - 1));
  const months = Array.from({ length: LOSS_MONTHS }, (_, i) => {
    const d = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - (LOSS_MONTHS - 1 - i), 1),
    );
    return { key: toDateInput(d).slice(0, 7), date: d };
  });
  // a day of slack covers the timezone offset; rows are matched by local date key below
  const salesSince = addDays(firstDay, -1);
  const lossSince = addDays(months[0].date, -1);

  // the date or month an instant falls on where the pharmacy is
  const localDay = sql<string>`to_char(${saleRows.createdAt} at time zone ${timeZone}, 'YYYY-MM-DD')`;
  const localMonth = sql<string>`to_char(${adjustmentRows.createdAt} at time zone ${timeZone}, 'YYYY-MM')`;
  const revenue = sql`sum(${saleLines.quantity}::bigint * ${saleLines.sellPrice})`.mapWith(Number);
  const firstName = sql<string>`(array_agg(${saleLines.medicineName} order by ${saleRows.createdAt}))[1]`;

  const [daily, losses, top] = await Promise.all([
    db()
      .select({
        day: localDay,
        sales: sql`sum(${saleRows.totalAmount})`.mapWith(Number),
        cost: sql`sum(${saleRows.totalCost})`.mapWith(Number),
      })
      .from(saleRows)
      .where(and(eq(saleRows.pharmacyId, pharmacyId), gte(saleRows.createdAt, salesSince)))
      .groupBy(sql`1`),
    db()
      .select({
        month: localMonth,
        reason: adjustmentRows.reason,
        value: sql`sum(${adjustmentRows.value})`.mapWith(Number),
      })
      .from(adjustmentRows)
      .where(
        and(
          eq(adjustmentRows.pharmacyId, pharmacyId),
          gte(adjustmentRows.createdAt, lossSince),
          inArray(adjustmentRows.reason, ["expired", "damaged", "supplier_return"]),
        ),
      )
      .groupBy(sql`1`, adjustmentRows.reason),
    db()
      .select({
        name: firstName,
        units: sql`sum(${saleLines.quantity})`.mapWith(Number),
        revenue,
      })
      .from(saleLines)
      .innerJoin(saleRows, eq(saleRows.id, saleLines.saleId))
      .where(
        and(
          eq(saleLines.pharmacyId, pharmacyId),
          gte(saleRows.createdAt, salesSince),
          sql`${localDay} >= ${toDateInput(firstDay)}`,
        ),
      )
      .groupBy(saleLines.medicineId)
      .orderBy(desc(revenue), asc(firstName))
      .limit(7),
  ]);

  const byDay = new Map(daily.map((d) => [d.day, d]));
  const sales: DailySales[] = Array.from({ length: SALES_DAYS }, (_, i) => {
    const date = addDays(firstDay, i);
    const row = byDay.get(toDateInput(date));
    return {
      label: dayLabel.format(date),
      sales: row?.sales ?? 0,
      profit: row ? row.sales - row.cost : 0,
    };
  });

  const adjustments: MonthlyLoss[] = months.map(({ key, date }) => {
    const rows = losses.filter((l) => l.month === key);
    const sum = (match: (reason: string) => boolean) =>
      rows.reduce((n, l) => n + (match(l.reason) ? l.value : 0), 0);
    return {
      label: monthLabel.format(date),
      writtenOff: sum((r) => r !== "supplier_return"),
      returned: sum((r) => r === "supplier_return"),
    };
  });

  return { sales, adjustments, topSellers: top };
}
