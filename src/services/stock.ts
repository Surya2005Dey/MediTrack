/*
 * All stock changes go through this file.
 * Every function takes a Ctx built from the signed session - never from user input.
 */
import mongoose, { Types, type ClientSession } from "mongoose";
import { z } from "zod";
import { connectDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { isRealDate, parseDateOnly, todayIn } from "@/lib/format";
import {
  Adjustment,
  Batch,
  Medicine,
  Pharmacy,
  Purchase,
  Sale,
  Supplier,
  type IStockLine,
} from "@/models";

export interface Ctx {
  pharmacyId: string;
  userId: string;
  userName: string;
}

const id = z.string().regex(/^[a-f0-9]{24}$/i, "Invalid id");
const quantity = z.coerce.number().int().positive().max(1_000_000);
const money = z.number().int().min(0).max(1_000_000_000); // minor units

export const saleInput = z.object({
  customerName: z.string().trim().max(100).optional(),
  lines: z.array(z.object({ medicineId: id, quantity })).min(1, "Add at least one item").max(100),
});

export const purchaseInput = z.object({
  supplierId: id.optional(),
  invoiceNo: z.string().trim().max(60).optional(),
  lines: z
    .array(
      z.object({
        medicineId: id,
        batchNo: z.string().trim().min(1, "Batch number is required").max(40),
        expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expiry date is required"),
        quantity,
        costPrice: money,
        sellPrice: money,
      }),
    )
    .min(1, "Add at least one item")
    .max(100),
});

export const adjustmentInput = z.object({
  batchId: id,
  quantity,
  reason: z.enum(["supplier_return", "expired", "damaged", "count_correction"]),
  note: z.string().trim().max(300).optional(),
});

async function inTransaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession();
  try {
    // withTransaction retries automatically when two writers collide
    return await session.withTransaction(() => work(session));
  } finally {
    await session.endSession();
  }
}

/**
 * Atomic guard: the update only matches while enough units remain,
 * so stock can never go negative even under concurrent sales.
 */
async function takeFromBatch(
  pharmacyId: Types.ObjectId,
  batchId: Types.ObjectId,
  qty: number,
  session: ClientSession,
) {
  const res = await Batch.updateOne(
    { _id: batchId, pharmacyId, quantity: { $gte: qty } },
    { $inc: { quantity: -qty } },
    { session },
  );
  if (res.modifiedCount !== 1) throw new AppError("Stock just changed. Please try again.");
}

/** Sell using FEFO (First Expiry, First Out). All lines succeed or none do. */
export async function createSale(ctx: Ctx, raw: z.input<typeof saleInput>) {
  const input = saleInput.parse(raw);
  await connectDb();
  const pharmacyId = new Types.ObjectId(ctx.pharmacyId);

  // merge duplicate lines
  const wanted = new Map<string, number>();
  for (const l of input.lines)
    wanted.set(l.medicineId, (wanted.get(l.medicineId) ?? 0) + l.quantity);

  // bill number is reserved outside the transaction so counters do not block each other
  const pharmacy = await Pharmacy.findByIdAndUpdate(
    pharmacyId,
    { $inc: { billSeq: 1 } },
    { returnDocument: "after" },
  ).lean();
  if (!pharmacy) throw new AppError("Pharmacy not found");
  const today = todayIn(pharmacy.timezone);

  return inTransaction(async (session) => {
    const lines: IStockLine[] = [];

    for (const [medicineId, qty] of wanted) {
      const medicine = await Medicine.findOne({ _id: medicineId, pharmacyId })
        .session(session)
        .lean();
      if (!medicine) throw new AppError("Medicine not found");

      const batches = await Batch.find({
        pharmacyId,
        medicineId: medicine._id,
        quantity: { $gt: 0 },
        expiryDate: { $gte: today }, // expired stock can never be sold
      })
        .sort({ expiryDate: 1, createdAt: 1 })
        .session(session)
        .lean();

      const available = batches.reduce((n, b) => n + b.quantity, 0);
      if (available < qty)
        throw new AppError(`Not enough stock of ${medicine.name}: ${available} available.`);

      let remaining = qty;
      for (const batch of batches) {
        if (remaining === 0) break;
        const take = Math.min(remaining, batch.quantity);
        await takeFromBatch(pharmacyId, batch._id, take, session);
        lines.push({
          medicineId: medicine._id,
          batchId: batch._id,
          medicineName: medicine.name,
          batchNo: batch.batchNo,
          expiryDate: batch.expiryDate,
          quantity: take,
          costPrice: batch.costPrice,
          sellPrice: batch.sellPrice,
        });
        remaining -= take;
      }
    }

    const [sale] = await Sale.create(
      [
        {
          pharmacyId,
          billNo: pharmacy.billSeq,
          customerName: input.customerName || undefined,
          lines,
          totalAmount: lines.reduce((n, l) => n + l.quantity * l.sellPrice, 0),
          totalCost: lines.reduce((n, l) => n + l.quantity * l.costPrice, 0),
          createdBy: ctx.userId,
          createdByName: ctx.userName,
        },
      ],
      { session },
    );
    return { saleId: String(sale._id), billNo: sale.billNo, totalAmount: sale.totalAmount };
  });
}

/** Stock-in. Adds to an existing batch or creates it. */
export async function receiveStock(ctx: Ctx, raw: z.input<typeof purchaseInput>) {
  const input = purchaseInput.parse(raw);
  await connectDb();
  const pharmacyId = new Types.ObjectId(ctx.pharmacyId);

  return inTransaction(async (session) => {
    const supplier = input.supplierId
      ? await Supplier.findOne({ _id: input.supplierId, pharmacyId }).session(session).lean()
      : null;
    if (input.supplierId && !supplier) throw new AppError("Supplier not found");

    const pharmacy = await Pharmacy.findById(pharmacyId).session(session).lean();
    if (!pharmacy) throw new AppError("Pharmacy not found");
    const today = todayIn(pharmacy.timezone);

    const lines: IStockLine[] = [];
    for (const l of input.lines) {
      // writing to the medicine makes a concurrent delete conflict with this transaction
      const medicine = await Medicine.findOneAndUpdate(
        { _id: l.medicineId, pharmacyId },
        { $set: { updatedAt: new Date() } },
        { session, returnDocument: "after" },
      ).lean();
      if (!medicine) throw new AppError("Medicine not found");

      const batchNo = l.batchNo.toUpperCase();
      const expiryDate = parseDateOnly(l.expiryDate);
      if (!isRealDate(l.expiryDate)) throw new AppError("Invalid expiry date");
      if (expiryDate < today)
        throw new AppError(`Batch ${batchNo} has already expired. Check the expiry date.`);

      const existing = await Batch.findOne({ pharmacyId, medicineId: medicine._id, batchNo })
        .session(session)
        .lean();
      if (existing && existing.expiryDate.getTime() !== expiryDate.getTime())
        throw new AppError(`Batch ${batchNo} already exists with a different expiry date.`);

      // Units already on the shelf keep their value: cost is averaged, and the original
      // supplier stays (it decides the return window) while any of its stock remains.
      const held = existing?.quantity ?? 0;
      const costPrice = Math.round(
        (held * (existing?.costPrice ?? 0) + l.quantity * l.costPrice) / (held + l.quantity),
      );
      const keepSupplier = held > 0 && existing?.supplierId;

      const batch = await Batch.findOneAndUpdate(
        { pharmacyId, medicineId: medicine._id, batchNo },
        {
          $inc: { quantity: l.quantity },
          $set: {
            costPrice,
            sellPrice: l.sellPrice,
            ...(supplier && !keepSupplier ? { supplierId: supplier._id } : {}),
          },
          $setOnInsert: { expiryDate },
          // a refilled empty batch must not keep pointing at its old supplier
          ...(held === 0 && !supplier ? { $unset: { supplierId: 1 } } : {}),
        },
        { upsert: true, returnDocument: "after", session },
      ).lean();

      lines.push({
        medicineId: medicine._id,
        batchId: batch!._id,
        medicineName: medicine.name,
        batchNo,
        expiryDate,
        quantity: l.quantity,
        costPrice: l.costPrice,
        sellPrice: l.sellPrice,
      });
    }

    const [purchase] = await Purchase.create(
      [
        {
          pharmacyId,
          supplierId: supplier?._id,
          supplierName: supplier?.name,
          invoiceNo: input.invoiceNo || undefined,
          lines,
          totalCost: lines.reduce((n, l) => n + l.quantity * l.costPrice, 0),
          createdBy: ctx.userId,
          createdByName: ctx.userName,
        },
      ],
      { session },
    );
    return { purchaseId: String(purchase._id), totalCost: purchase.totalCost };
  });
}

/** Return to supplier, write off, or correct a count downwards. Owner only (check in caller). */
export async function adjustStock(ctx: Ctx, raw: z.input<typeof adjustmentInput>) {
  const input = adjustmentInput.parse(raw);
  await connectDb();
  const pharmacyId = new Types.ObjectId(ctx.pharmacyId);

  return inTransaction(async (session) => {
    const batch = await Batch.findOne({ _id: input.batchId, pharmacyId }).session(session).lean();
    if (!batch) throw new AppError("Batch not found");
    if (batch.quantity < input.quantity)
      throw new AppError(`Only ${batch.quantity} units are in this batch.`);
    const medicine = await Medicine.findOne({ _id: batch.medicineId, pharmacyId })
      .session(session)
      .lean();

    await takeFromBatch(pharmacyId, batch._id, input.quantity, session);
    await Adjustment.create(
      [
        {
          pharmacyId,
          medicineId: batch.medicineId,
          batchId: batch._id,
          medicineName: medicine?.name,
          batchNo: batch.batchNo,
          reason: input.reason,
          quantity: input.quantity,
          value: input.quantity * batch.costPrice,
          note: input.note || undefined,
          createdBy: ctx.userId,
          createdByName: ctx.userName,
        },
      ],
      { session },
    );
  });
}
