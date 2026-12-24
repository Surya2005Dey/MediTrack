import mongoose, { Types } from "mongoose";
import { connectDb } from "@/lib/db";
import { addDays, todayIn, toDateInput } from "@/lib/format";
import { allModels, Batch, Medicine, Pharmacy, Sale, Supplier } from "@/models";
import { receiveStock, type Ctx } from "@/services/stock";

export async function setupDb() {
  await connectDb();
  // never wipe anything but a test database
  if (!mongoose.connection.name.endsWith("_test"))
    throw new Error(`Refusing to clear database "${mongoose.connection.name}"`);
  await Promise.all(allModels.map((m) => mongoose.connection.collection(m.collection.name).deleteMany({})));
}

export async function teardownDb() {
  await mongoose.disconnect();
}

export async function makePharmacy(name = "Test Pharmacy") {
  const pharmacy = await Pharmacy.create({ name });
  const ctx: Ctx = {
    pharmacyId: String(pharmacy._id),
    userId: String(new Types.ObjectId()),
    userName: `${name} user`,
  };
  return ctx;
}

export async function makeMedicine(ctx: Ctx, name: string, reorderLevel = 0) {
  const medicine = await Medicine.create({ pharmacyId: ctx.pharmacyId, name, reorderLevel });
  return String(medicine._id);
}

export async function makeSupplier(ctx: Ctx, name: string, returnWindowDays = 60) {
  const supplier = await Supplier.create({ pharmacyId: ctx.pharmacyId, name, returnWindowDays });
  return String(supplier._id);
}

/** "YYYY-MM-DD" relative to today in the default pharmacy timezone */
export const dateIn = (days: number) => toDateInput(addDays(todayIn(), days));

export function line(medicineId: string, batchNo: string, days: number, quantity: number) {
  return { medicineId, batchNo, expiryDate: dateIn(days), quantity, costPrice: 100, sellPrice: 150 };
}

export async function stockUp(ctx: Ctx, ...lines: ReturnType<typeof line>[]) {
  return receiveStock(ctx, { lines });
}

/** receiveStock refuses expired stock, so tests age the batch after receiving it */
export async function expireBatch(ctx: Ctx, batchNo: string, daysAgo: number) {
  await Batch.updateOne(
    { pharmacyId: ctx.pharmacyId, batchNo },
    { expiryDate: addDays(todayIn(), -daysAgo) },
  );
}

/** batchNo -> quantity */
export async function quantities(ctx: Ctx): Promise<Record<string, number>> {
  const batches = await Batch.find({ pharmacyId: ctx.pharmacyId }).lean();
  return Object.fromEntries(batches.map((b) => [b.batchNo, b.quantity]));
}

export async function batchId(ctx: Ctx, batchNo: string) {
  const batch = await Batch.findOne({ pharmacyId: ctx.pharmacyId, batchNo }).lean();
  return String(batch!._id);
}

export const salesOf = (ctx: Ctx) =>
  Sale.find({ pharmacyId: ctx.pharmacyId }).sort({ billNo: 1 }).lean();
