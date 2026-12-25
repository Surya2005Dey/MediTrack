/*
 * One place that turns raw stock + sales into forecasts and "what should I do" actions.
 * Used by dashboard, inventory, alerts, reports and the daily job.
 */
import { and, asc, desc, eq, gt, gte, isNotNull, sql } from "drizzle-orm";
import {
  batches as batchRows,
  medicines as medicineRows,
  pharmacies,
  saleLines,
  sales,
  suppliers as supplierRows,
} from "@/db/schema";
import { db } from "@/lib/db";
import { addDays, daysBetween, formatDate, todayIn, units } from "@/lib/format";
import { forecastMedicine, VELOCITY_WINDOW_DAYS, type MedicineForecast } from "@/lib/forecast";

export interface MedicineInsight extends MedicineForecast {
  medicineId: string;
  name: string;
  genericName?: string;
  form: string;
  unit: string;
  shelf?: string;
  reorderLevel: number;
  stockValue: number; // non-expired stock at cost
  neverStocked: boolean; // added to the list, but no batch was ever entered
}

export type ActionType = "add_stock" | "write_off" | "return" | "sell_first" | "reorder" | "stop_buying";

export interface ActionItem {
  id: string; // stable, safe to use as a React key and notification key
  type: ActionType;
  priority: number; // 1 = most urgent
  title: string;
  detail: string;
  value: number; // money at stake in minor units, 0 if not applicable
  medicineId: string;
  batchId?: string;
  deadline?: Date;
}

export interface Insights {
  today: Date;
  medicines: MedicineInsight[];
  actions: ActionItem[];
  totals: {
    stockValue: number;
    atRiskValue: number;
    expiredValue: number;
    expiringSoonValue: number; // within the pharmacy's alert days
    lowStockCount: number;
  };
}

export async function getInsights(pharmacyId: string): Promise<Insights> {
  const [pharmacy] = await db().select().from(pharmacies).where(eq(pharmacies.id, pharmacyId));
  if (!pharmacy) throw new Error("Pharmacy not found");

  const today = todayIn(pharmacy.timezone);
  const since = addDays(new Date(), -VELOCITY_WINDOW_DAYS);

  const [medicines, batches, suppliers, sold, everSold, latestSupplied, everStocked] = await Promise.all([
    db()
      .select()
      .from(medicineRows)
      .where(eq(medicineRows.pharmacyId, pharmacyId))
      .orderBy(asc(medicineRows.name)),
    db()
      .select()
      .from(batchRows)
      .where(and(eq(batchRows.pharmacyId, pharmacyId), gt(batchRows.quantity, 0)))
      // the order a sale takes them in, so the forecast and the counter agree
      .orderBy(asc(batchRows.expiryDate), asc(batchRows.createdAt), asc(batchRows.id)),
    db().select().from(supplierRows).where(eq(supplierRows.pharmacyId, pharmacyId)),
    db()
      .select({
        medicineId: saleLines.medicineId,
        qty: sql`sum(${saleLines.quantity})`.mapWith(Number),
      })
      .from(saleLines)
      .innerJoin(sales, eq(sales.id, saleLines.saleId))
      .where(and(eq(saleLines.pharmacyId, pharmacyId), gte(sales.createdAt, since)))
      .groupBy(saleLines.medicineId),
    db()
      .selectDistinct({ medicineId: saleLines.medicineId })
      .from(saleLines)
      .where(eq(saleLines.pharmacyId, pharmacyId)),
    // includes sold-out batches: an empty shelf is when the lead time matters most
    db()
      .selectDistinctOn([batchRows.medicineId], {
        medicineId: batchRows.medicineId,
        supplierId: batchRows.supplierId,
      })
      .from(batchRows)
      .where(and(eq(batchRows.pharmacyId, pharmacyId), isNotNull(batchRows.supplierId)))
      .orderBy(asc(batchRows.medicineId), desc(batchRows.createdAt)),
    db()
      .selectDistinct({ medicineId: batchRows.medicineId })
      .from(batchRows)
      .where(eq(batchRows.pharmacyId, pharmacyId)),
  ]);
  const stockedIds = new Set(everStocked.map((r) => r.medicineId));
  const soldIds = new Set(everSold.map((r) => r.medicineId));
  const latestSupplier = new Map(latestSupplied.map((r) => [r.medicineId, r.supplierId!]));

  const supplierById = new Map(suppliers.map((s) => [s.id, s]));
  const soldById = new Map(sold.map((s) => [s.medicineId, s.qty]));
  const batchesByMedicine = Map.groupBy(batches, (b) => b.medicineId);

  const insights: MedicineInsight[] = medicines.map((m) => {
    const own = batchesByMedicine.get(m.id) ?? [];
    const leadTimeDays = supplierById.get(latestSupplier.get(m.id) ?? "")?.leadTimeDays ?? 3;

    const forecast = forecastMedicine({
      batches: own.map((b) => {
        const supplier = b.supplierId ? supplierById.get(b.supplierId) : undefined;
        return {
          id: b.id,
          batchNo: b.batchNo,
          expiryDate: b.expiryDate,
          quantity: b.quantity,
          costPrice: b.costPrice,
          sellPrice: b.sellPrice,
          supplierId: supplier?.id,
          supplierName: supplier?.name,
          returnWindowDays: supplier?.returnWindowDays,
        };
      }),
      unitsSold: soldById.get(m.id) ?? 0,
      historyDays: daysBetween(m.createdAt, new Date()) + 1,
      today,
      reorderLevel: m.reorderLevel,
      leadTimeDays,
      coverDays: pharmacy.coverDays,
      everSold: soldIds.has(m.id),
    });

    return {
      ...forecast,
      medicineId: m.id,
      name: m.name,
      genericName: m.genericName ?? undefined,
      form: m.form,
      unit: m.unit,
      shelf: m.shelf ?? undefined,
      reorderLevel: m.reorderLevel,
      neverStocked: !stockedIds.has(m.id),
      stockValue: forecast.batches.reduce(
        (n, b) => n + (b.expired ? 0 : b.quantity * b.costPrice),
        0,
      ),
    };
  });

  const actions = buildActions(insights);
  const totals = {
    stockValue: 0,
    atRiskValue: 0,
    expiredValue: 0,
    expiringSoonValue: 0,
    lowStockCount: 0,
  };
  for (const m of insights) {
    totals.stockValue += m.stockValue;
    totals.atRiskValue += m.atRiskValue;
    if (m.lowStock) totals.lowStockCount++;
    for (const b of m.batches) {
      if (b.expired) totals.expiredValue += b.quantity * b.costPrice;
      else if (b.daysToExpiry <= pharmacy.expiryAlertDays)
        totals.expiringSoonValue += b.quantity * b.costPrice;
    }
  }

  return { today, medicines: insights, actions, totals };
}

function buildActions(medicines: MedicineInsight[]): ActionItem[] {
  const actions: ActionItem[] = [];

  for (const m of medicines) {
    for (const b of m.batches) {
      const base = { medicineId: m.medicineId, batchId: b.id };
      if (b.expired) {
        actions.push({
          ...base,
          id: `write_off:${b.id}`,
          type: "write_off",
          priority: 1,
          title: `Remove expired ${m.name} from the shelf`,
          detail: `Batch ${b.batchNo} (${units(b.quantity, m.unit)}) expired on ${formatDate(b.expiryDate)}.`,
          value: b.quantity * b.costPrice,
        });
      } else if (b.atRiskQty > 0) {
        const returnable = b.daysToReturn !== undefined && b.daysToReturn >= 0;
        if (returnable) {
          actions.push({
            ...base,
            id: `return:${b.id}`,
            type: "return",
            priority: b.daysToReturn! <= 14 ? 1 : 2,
            title: `Return ${units(b.atRiskQty, m.unit)} of ${m.name} to ${b.supplierName}`,
            detail: `Batch ${b.batchNo} will not sell before ${formatDate(b.expiryDate)}. Return by ${formatDate(b.returnBy!)}.`,
            value: b.atRiskValue,
            deadline: b.returnBy,
          });
        } else {
          actions.push({
            ...base,
            id: `sell_first:${b.id}`,
            type: "sell_first",
            priority: b.daysToExpiry <= 30 ? 1 : 2,
            title: `Push ${m.name} batch ${b.batchNo} (discount or move to front)`,
            detail: `${b.atRiskQty} of ${units(b.quantity, m.unit)} likely to expire on ${formatDate(b.expiryDate)}.`,
            value: b.atRiskValue,
            deadline: b.expiryDate,
          });
        }
      }
    }

    if (m.neverStocked) {
      // nothing ran out: the stock was never entered, so an order would be a wild guess
      actions.push({
        id: `add_stock:${m.medicineId}`,
        type: "add_stock",
        priority: 2,
        title: `Enter the stock of ${m.name}`,
        detail: "It is in your list, but its quantity and expiry date were not entered yet.",
        value: 0,
        medicineId: m.medicineId,
      });
    } else if (m.lowStock) {
      actions.push({
        id: `reorder:${m.medicineId}`,
        type: "reorder",
        priority: m.stock === 0 ? 1 : 2,
        title:
          m.suggestedOrder > 0
            ? `Order ${units(m.suggestedOrder, m.unit)} of ${m.name}`
            : `Restock ${m.name}`,
        detail:
          m.stock === 0
            ? "Out of stock."
            : m.atRiskQty
              ? `Only ${m.stock} left, and about ${m.atRiskQty} of them may expire unsold.`
              : `Only ${m.stock} left${m.daysOfStock !== null ? `, about ${m.daysOfStock} days` : ""}.`,
        value: 0,
        medicineId: m.medicineId,
      });
    } else if (m.overstock) {
      actions.push({
        id: `stop_buying:${m.medicineId}`,
        type: "stop_buying",
        priority: 3,
        title: `Do not reorder ${m.name} for now`,
        detail:
          m.daysOfStock === null
            ? `${units(m.stock, m.unit)} in stock and no sales in 30 days.`
            : `Stock would last about ${m.daysOfStock} days.`,
        value: m.stockValue,
        medicineId: m.medicineId,
      });
    }
  }

  return actions.sort((a, b) => a.priority - b.priority || b.value - a.value);
}
