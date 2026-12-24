/* Owner-only figures: they include cost and profit. Money is in minor units. */
import { Types } from "mongoose";
import { connectDb } from "@/lib/db";
import { addDays, todayIn, toDateInput } from "@/lib/format";
import { Adjustment, Sale } from "@/models";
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
  await connectDb();
  const tenantId = new Types.ObjectId(pharmacyId);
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

  const [daily, losses, top] = await Promise.all([
    Sale.aggregate<{ _id: string; sales: number; cost: number }>([
      { $match: { pharmacyId: tenantId, createdAt: { $gte: salesSince } } },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: timeZone } },
          sales: { $sum: "$totalAmount" },
          cost: { $sum: "$totalCost" },
        },
      },
    ]),
    Adjustment.aggregate<{ _id: { month: string; reason: string }; value: number }>([
      {
        $match: {
          pharmacyId: tenantId,
          createdAt: { $gte: lossSince },
          reason: { $in: ["expired", "damaged", "supplier_return"] },
        },
      },
      {
        $group: {
          _id: {
            month: { $dateToString: { format: "%Y-%m", date: "$createdAt", timezone: timeZone } },
            reason: "$reason",
          },
          value: { $sum: "$value" },
        },
      },
    ]),
    Sale.aggregate<TopSeller>([
      { $match: { pharmacyId: tenantId, createdAt: { $gte: salesSince } } },
      {
        $match: {
          $expr: {
            $gte: [
              { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: timeZone } },
              toDateInput(firstDay),
            ],
          },
        },
      },
      { $unwind: "$lines" },
      {
        $group: {
          _id: "$lines.medicineId",
          name: { $first: "$lines.medicineName" },
          units: { $sum: "$lines.quantity" },
          revenue: { $sum: { $multiply: ["$lines.quantity", "$lines.sellPrice"] } },
        },
      },
      { $sort: { revenue: -1, name: 1 } },
      { $limit: 7 },
      { $project: { _id: 0, name: 1, units: 1, revenue: 1 } },
    ]),
  ]);

  const byDay = new Map(daily.map((d) => [d._id, d]));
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
    const rows = losses.filter((l) => l._id.month === key);
    const sum = (match: (reason: string) => boolean) =>
      rows.reduce((n, l) => n + (match(l._id.reason) ? l.value : 0), 0);
    return {
      label: monthLabel.format(date),
      writtenOff: sum((r) => r !== "supplier_return"),
      returned: sum((r) => r === "supplier_return"),
    };
  });

  return { sales, adjustments, topSellers: top };
}
