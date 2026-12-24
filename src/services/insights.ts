/*
 * One place that turns raw stock + sales into forecasts and "what should I do" actions.
 * Used by dashboard, inventory, alerts, reports and the daily job.
 */
import { Types } from "mongoose";
import { connectDb } from "@/lib/db";
import { addDays, daysBetween, formatDate, todayIn, units } from "@/lib/format";
import { forecastMedicine, VELOCITY_WINDOW_DAYS, type MedicineForecast } from "@/lib/forecast";
import { Batch, Medicine, Pharmacy, Sale, Supplier } from "@/models";

export interface MedicineInsight extends MedicineForecast {
  medicineId: string;
  name: string;
  genericName?: string;
  form: string;
  unit: string;
  shelf?: string;
  reorderLevel: number;
  stockValue: number; // non-expired stock at cost
}

export type ActionType = "write_off" | "return" | "sell_first" | "reorder" | "stop_buying";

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
  await connectDb();
  const tenantId = new Types.ObjectId(pharmacyId);
  const pharmacy = await Pharmacy.findById(tenantId).lean();
  if (!pharmacy) throw new Error("Pharmacy not found");

  const today = todayIn(pharmacy.timezone);
  const since = addDays(new Date(), -VELOCITY_WINDOW_DAYS);

  const [medicines, batches, suppliers, sold, everSold, latestSupplied] = await Promise.all([
    Medicine.find({ pharmacyId: tenantId }).sort({ name: 1 }).lean(),
    Batch.find({ pharmacyId: tenantId, quantity: { $gt: 0 } }).lean(),
    Supplier.find({ pharmacyId: tenantId }).lean(),
    Sale.aggregate<{ _id: Types.ObjectId; qty: number }>([
      { $match: { pharmacyId: tenantId, createdAt: { $gte: since } } },
      { $unwind: "$lines" },
      { $group: { _id: "$lines.medicineId", qty: { $sum: "$lines.quantity" } } },
    ]),
    Sale.distinct("lines.medicineId", { pharmacyId: tenantId }),
    // includes sold-out batches: an empty shelf is when the lead time matters most
    Batch.aggregate<{ _id: Types.ObjectId; supplierId: Types.ObjectId }>([
      { $match: { pharmacyId: tenantId, supplierId: { $ne: null } } },
      { $sort: { createdAt: -1 } },
      { $group: { _id: "$medicineId", supplierId: { $first: "$supplierId" } } },
    ]),
  ]);
  const soldIds = new Set(everSold.map(String));
  const latestSupplier = new Map(latestSupplied.map((r) => [String(r._id), String(r.supplierId)]));

  const supplierById = new Map(suppliers.map((s) => [String(s._id), s]));
  const soldById = new Map(sold.map((s) => [String(s._id), s.qty]));
  const batchesByMedicine = Map.groupBy(batches, (b) => String(b.medicineId));

  const insights: MedicineInsight[] = medicines.map((m) => {
    const own = batchesByMedicine.get(String(m._id)) ?? [];
    const leadTimeDays =
      supplierById.get(latestSupplier.get(String(m._id)) ?? "")?.leadTimeDays ?? 3;

    const forecast = forecastMedicine({
      batches: own.map((b) => {
        const supplier = b.supplierId ? supplierById.get(String(b.supplierId)) : undefined;
        return {
          id: String(b._id),
          batchNo: b.batchNo,
          expiryDate: b.expiryDate,
          quantity: b.quantity,
          costPrice: b.costPrice,
          sellPrice: b.sellPrice,
          supplierId: supplier ? String(supplier._id) : undefined,
          supplierName: supplier?.name,
          returnWindowDays: supplier?.returnWindowDays,
        };
      }),
      unitsSold: soldById.get(String(m._id)) ?? 0,
      historyDays: daysBetween(m.createdAt, new Date()) + 1,
      today,
      reorderLevel: m.reorderLevel,
      leadTimeDays,
      coverDays: pharmacy.coverDays,
      everSold: soldIds.has(String(m._id)),
    });

    return {
      ...forecast,
      medicineId: String(m._id),
      name: m.name,
      genericName: m.genericName,
      form: m.form,
      unit: m.unit,
      shelf: m.shelf,
      reorderLevel: m.reorderLevel,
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

    if (m.lowStock) {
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
