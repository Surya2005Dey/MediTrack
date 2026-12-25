/*
 * All stock changes go through this file.
 * Every function takes a Ctx built from the signed session - never from user input.
 */
import { and, asc, eq, gt, gte, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import {
  adjustments,
  batches,
  medicines,
  pharmacies,
  purchaseLines,
  purchases,
  saleLines,
  sales,
  suppliers,
} from "@/db/schema";
import { db, inTransaction, type Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { isRealDate, parseDateOnly, todayIn } from "@/lib/format";
import { idSchema as id } from "@/lib/ids";

export interface Ctx {
  pharmacyId: string;
  userId: string;
  userName: string;
  /** set for staff: they may receive stock, but not reprice what is already on the shelf */
  keepPrices?: boolean;
}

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

/**
 * Atomic guard: the update only matches while enough units remain,
 * so stock can never go negative even under concurrent sales.
 */
async function takeFromBatch(tx: Tx, pharmacyId: string, batchId: string, qty: number) {
  const changed = await tx
    .update(batches)
    .set({ quantity: sql`${batches.quantity} - ${qty}` })
    .where(
      and(eq(batches.id, batchId), eq(batches.pharmacyId, pharmacyId), gte(batches.quantity, qty)),
    )
    .returning({ id: batches.id });
  if (changed.length !== 1) throw new AppError("Stock just changed. Please try again.");
}

/** Sell using FEFO (First Expiry, First Out). All lines succeed or none do. */
export async function createSale(ctx: Ctx, raw: z.input<typeof saleInput>) {
  const input = saleInput.parse(raw);
  const { pharmacyId } = ctx;

  // merge duplicate lines
  const wanted = new Map<string, number>();
  for (const l of input.lines)
    wanted.set(l.medicineId, (wanted.get(l.medicineId) ?? 0) + l.quantity);
  const medicineIds = [...wanted.keys()];

  // bill number is reserved outside the transaction so counters do not block each other
  const [pharmacy] = await db()
    .update(pharmacies)
    .set({ billSeq: sql`${pharmacies.billSeq} + 1` })
    .where(eq(pharmacies.id, pharmacyId))
    .returning({ billSeq: pharmacies.billSeq, timezone: pharmacies.timezone });
  if (!pharmacy) throw new AppError("Pharmacy not found");
  const today = todayIn(pharmacy.timezone);

  return inTransaction(async (tx) => {
    const found = await tx
      .select({ id: medicines.id, name: medicines.name })
      .from(medicines)
      .where(and(eq(medicines.pharmacyId, pharmacyId), inArray(medicines.id, medicineIds)));
    const names = new Map(found.map((m) => [m.id, m.name]));

    // Locked until the sale is saved, so a second sale waits and then sees what is left.
    // Every sale locks in this same order, so two of them cannot wait on each other.
    const stock = await tx
      .select()
      .from(batches)
      .where(
        and(
          eq(batches.pharmacyId, pharmacyId),
          inArray(batches.medicineId, medicineIds),
          gt(batches.quantity, 0),
          gte(batches.expiryDate, today), // expired stock can never be sold
        ),
      )
      .orderBy(
        asc(batches.medicineId),
        asc(batches.expiryDate),
        asc(batches.createdAt),
        asc(batches.id),
      )
      .for("update");

    const lines: Omit<typeof saleLines.$inferInsert, "saleId">[] = [];
    for (const [medicineId, qty] of wanted) {
      const name = names.get(medicineId);
      if (name === undefined) throw new AppError("Medicine not found");

      const own = stock.filter((b) => b.medicineId === medicineId);
      const available = own.reduce((n, b) => n + b.quantity, 0);
      if (available < qty) throw new AppError(`Not enough stock of ${name}: ${available} available.`);

      let remaining = qty;
      for (const batch of own) {
        if (remaining === 0) break;
        const take = Math.min(remaining, batch.quantity);
        await takeFromBatch(tx, pharmacyId, batch.id, take);
        lines.push({
          pharmacyId,
          lineNo: lines.length + 1,
          medicineId,
          batchId: batch.id,
          medicineName: name,
          batchNo: batch.batchNo,
          expiryDate: batch.expiryDate,
          quantity: take,
          costPrice: batch.costPrice,
          sellPrice: batch.sellPrice,
        });
        remaining -= take;
      }
    }

    const [sale] = await tx
      .insert(sales)
      .values({
        pharmacyId,
        billNo: pharmacy.billSeq,
        customerName: input.customerName || null,
        totalAmount: lines.reduce((n, l) => n + l.quantity * l.sellPrice, 0),
        totalCost: lines.reduce((n, l) => n + l.quantity * l.costPrice, 0),
        createdBy: ctx.userId,
        createdByName: ctx.userName,
      })
      .returning();
    await tx.insert(saleLines).values(lines.map((l) => ({ ...l, saleId: sale.id })));
    return { saleId: sale.id, billNo: sale.billNo, totalAmount: sale.totalAmount };
  });
}

/** Stock-in. Adds to an existing batch or creates it. */
export async function receiveStock(ctx: Ctx, raw: z.input<typeof purchaseInput>) {
  return inTransaction((tx) => receiveStockIn(tx, ctx, raw));
}

/** The same, as one step of a transaction that is already open. */
export async function receiveStockIn(tx: Tx, ctx: Ctx, raw: z.input<typeof purchaseInput>) {
  const input = purchaseInput.parse(raw);
  const { pharmacyId } = ctx;

  const [supplier] = input.supplierId
    ? await tx
        .select()
        .from(suppliers)
        .where(and(eq(suppliers.id, input.supplierId), eq(suppliers.pharmacyId, pharmacyId)))
    : [];
  if (input.supplierId && !supplier) throw new AppError("Supplier not found");

  const [pharmacy] = await tx
    .select({ timezone: pharmacies.timezone })
    .from(pharmacies)
    .where(eq(pharmacies.id, pharmacyId));
  if (!pharmacy) throw new AppError("Pharmacy not found");
  const today = todayIn(pharmacy.timezone);

  // Locking the medicines stops them being deleted meanwhile, and makes two deliveries of
  // the same one take turns. This lock strength still lets a sale refer to them.
  const found = await tx
    .select({ id: medicines.id, name: medicines.name })
    .from(medicines)
    .where(
      and(
        eq(medicines.pharmacyId, pharmacyId),
        inArray(medicines.id, input.lines.map((l) => l.medicineId)),
      ),
    )
    .orderBy(asc(medicines.id))
    .for("no key update");
  const names = new Map(found.map((m) => [m.id, m.name]));

  // The batches that may be topped up are locked now, in the same order a sale uses, not in
  // the order of the invoice: otherwise a sale and a delivery could wait on each other.
  await tx
    .select({ id: batches.id })
    .from(batches)
    .where(
      and(
        eq(batches.pharmacyId, pharmacyId),
        inArray(batches.medicineId, input.lines.map((l) => l.medicineId)),
        inArray(batches.batchNo, input.lines.map((l) => l.batchNo.toUpperCase())),
      ),
    )
    .orderBy(
      asc(batches.medicineId),
      asc(batches.expiryDate),
      asc(batches.createdAt),
      asc(batches.id),
    )
    .for("update");

  const lines: Omit<typeof purchaseLines.$inferInsert, "purchaseId">[] = [];
  for (const l of input.lines) {
    const name = names.get(l.medicineId);
    if (name === undefined) throw new AppError("Medicine not found");

    const batchNo = l.batchNo.toUpperCase();
    const expiryDate = parseDateOnly(l.expiryDate);
    if (!isRealDate(l.expiryDate)) throw new AppError("Invalid expiry date");
    if (expiryDate < today)
      throw new AppError(`Batch ${batchNo} has already expired. Check the expiry date.`);

    const [existing] = await tx
      .select()
      .from(batches)
      .where(
        and(
          eq(batches.pharmacyId, pharmacyId),
          eq(batches.medicineId, l.medicineId),
          eq(batches.batchNo, batchNo),
        ),
      )
      .for("update");
    if (existing && existing.expiryDate.getTime() !== expiryDate.getTime())
      throw new AppError(`Batch ${batchNo} already exists with a different expiry date.`);

    if (ctx.keepPrices && existing?.quantity && l.sellPrice !== existing.sellPrice)
      throw new AppError(
        `Batch ${batchNo} is already in stock at another selling price. Only the owner can change it.`,
      );

    // Units already on the shelf keep their value: cost is averaged, and the original
    // supplier stays (it decides the return window) while any of its stock remains.
    const held = existing?.quantity ?? 0;
    const costPrice = Math.round(
      (held * (existing?.costPrice ?? 0) + l.quantity * l.costPrice) / (held + l.quantity),
    );
    const keepSupplier = held > 0 && existing?.supplierId;

    let batchId: string;
    if (existing) {
      await tx
        .update(batches)
        .set({
          quantity: held + l.quantity,
          costPrice,
          sellPrice: l.sellPrice,
          // a refilled empty batch must not keep pointing at its old supplier
          supplierId:
            supplier && !keepSupplier
              ? supplier.id
              : held === 0 && !supplier
                ? null
                : existing.supplierId,
        })
        .where(and(eq(batches.id, existing.id), eq(batches.pharmacyId, pharmacyId)));
      batchId = existing.id;
    } else {
      const [created] = await tx
        .insert(batches)
        .values({
          pharmacyId,
          medicineId: l.medicineId,
          supplierId: supplier?.id,
          batchNo,
          expiryDate,
          quantity: l.quantity,
          costPrice,
          sellPrice: l.sellPrice,
        })
        .returning({ id: batches.id });
      batchId = created.id;
    }

    lines.push({
      pharmacyId,
      lineNo: lines.length + 1,
      medicineId: l.medicineId,
      batchId,
      medicineName: name,
      batchNo,
      expiryDate,
      quantity: l.quantity,
      costPrice: l.costPrice,
      sellPrice: l.sellPrice,
    });
  }

  const [purchase] = await tx
    .insert(purchases)
    .values({
      pharmacyId,
      supplierId: supplier?.id,
      supplierName: supplier?.name,
      invoiceNo: input.invoiceNo || null,
      totalCost: lines.reduce((n, l) => n + l.quantity * l.costPrice, 0),
      createdBy: ctx.userId,
      createdByName: ctx.userName,
    })
    .returning();
  await tx.insert(purchaseLines).values(lines.map((l) => ({ ...l, purchaseId: purchase.id })));
  return { purchaseId: purchase.id, totalCost: purchase.totalCost };
}

export const batchCorrection = purchaseInput.shape.lines.element
  .pick({ batchNo: true, expiryDate: true, costPrice: true, sellPrice: true })
  .extend({ batchId: id });

/**
 * Put right what was typed wrongly when a batch came in. Owner only (check in caller).
 * A date in the past is accepted, because the pack may really have expired: the batch then
 * stops being sold. Bills and stock-ins already recorded stay as they were issued.
 */
export async function correctBatch(pharmacyId: string, raw: z.input<typeof batchCorrection>) {
  const input = batchCorrection.parse(raw);
  if (!isRealDate(input.expiryDate)) throw new AppError("Invalid expiry date");
  const batchNo = input.batchNo.toUpperCase();
  const own = and(eq(batches.id, input.batchId), eq(batches.pharmacyId, pharmacyId));

  return inTransaction(async (tx) => {
    const [batch] = await tx.select({ medicineId: batches.medicineId }).from(batches).where(own);
    if (!batch) throw new AppError("Batch not found");
    // the medicine first, as a delivery does: it cannot bring in the same number meanwhile
    await tx
      .select({ id: medicines.id })
      .from(medicines)
      .where(and(eq(medicines.id, batch.medicineId), eq(medicines.pharmacyId, pharmacyId)))
      .for("no key update");

    const [clash] = await tx
      .select({ id: batches.id })
      .from(batches)
      .where(
        and(
          eq(batches.pharmacyId, pharmacyId),
          eq(batches.medicineId, batch.medicineId),
          eq(batches.batchNo, batchNo),
          ne(batches.id, input.batchId),
        ),
      );
    if (clash) throw new AppError(`This medicine already has another batch ${batchNo}.`);

    await tx
      .update(batches)
      .set({
        batchNo,
        expiryDate: parseDateOnly(input.expiryDate),
        costPrice: input.costPrice,
        sellPrice: input.sellPrice,
      })
      .where(own);
    return { batchNo };
  });
}

/** Return to supplier, write off, or correct a count downwards. Owner only (check in caller). */
export async function adjustStock(ctx: Ctx, raw: z.input<typeof adjustmentInput>) {
  const input = adjustmentInput.parse(raw);
  const { pharmacyId } = ctx;

  return inTransaction(async (tx) => {
    const [batch] = await tx
      .select()
      .from(batches)
      .where(and(eq(batches.id, input.batchId), eq(batches.pharmacyId, pharmacyId)))
      .for("update");
    if (!batch) throw new AppError("Batch not found");
    if (batch.quantity < input.quantity)
      throw new AppError(`Only ${batch.quantity} units are in this batch.`);
    const [medicine] = await tx
      .select({ name: medicines.name })
      .from(medicines)
      .where(and(eq(medicines.id, batch.medicineId), eq(medicines.pharmacyId, pharmacyId)));

    await takeFromBatch(tx, pharmacyId, batch.id, input.quantity);
    await tx.insert(adjustments).values({
      pharmacyId,
      medicineId: batch.medicineId,
      batchId: batch.id,
      medicineName: medicine.name,
      batchNo: batch.batchNo,
      reason: input.reason,
      quantity: input.quantity,
      value: input.quantity * batch.costPrice,
      note: input.note || null,
      createdBy: ctx.userId,
      createdByName: ctx.userName,
    });
  });
}
