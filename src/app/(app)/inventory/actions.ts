"use server";

import { and, eq, gt, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { adjustments, batches, medicines, purchaseLines, saleLines } from "@/db/schema";
import { requireOwner, requireUser } from "@/lib/auth";
import { db, inTransaction } from "@/lib/db";
import { AppError, toActionError, type ActionState } from "@/lib/errors";
import { parseDateOnly, todayIn, toMinor, units } from "@/lib/format";
import { idSchema as id } from "@/lib/ids";
import { stockFields } from "@/lib/stock-form";
import { adjustStock, correctBatch, receiveStockIn } from "@/services/stock";

const medicineSchema = z.object({
  name: z.string().trim().min(2, "Enter the medicine name").max(100),
  genericName: z.string().trim().max(100),
  form: z.string().trim().min(1).max(30),
  unit: z
    .string()
    .trim()
    .min(1, "Enter a unit such as tablet")
    .max(20)
    // people typed how many they have here ("18 tablet"), which then showed as "0 18 tablets"
    .regex(/^\D+$/, "The unit is only a word, such as tablet. Enter how many you have as the quantity."),
  shelf: z.string().trim().max(30),
  reorderLevel: z.coerce.number().int("Use a whole number").min(0).max(1_000_000),
});

/** Names are unique per pharmacy, ignoring upper and lower case. */
async function assertNameFree(pharmacyId: string, name: string, exceptId: string) {
  const [clash] = await db()
    .select({ name: medicines.name })
    .from(medicines)
    .where(
      and(
        eq(medicines.pharmacyId, pharmacyId),
        sql`lower(${medicines.name}) = lower(${name})`,
        ne(medicines.id, exceptId),
      ),
    );
  if (clash) throw new AppError(`${clash.name} is already in your inventory.`);
}

// in the order of the form, so the first thing missing is the first one named
const { quantity, expiryDate, batchNo, costPrice, sellPrice } = stockFields;
const openingStock = z.object({
  quantity,
  expiryDate,
  batchNo,
  costPrice,
  sellPrice,
  supplierId: z.string(),
});

/** The stock part of the form: nothing when it was left empty, everything when it was started. */
function readStock(formData: FormData, today: Date) {
  const typed = Object.fromEntries(
    Object.keys(openingStock.shape).map((key) => [key, String(formData.get(key) ?? "").trim()]),
  );
  // a supplier alone is not stock
  if (Object.keys(stockFields).every((key) => !typed[key])) return null;

  const { data, error } = openingStock.safeParse(typed);
  if (error) {
    const { message } = error.issues[0];
    throw new AppError(`To add stock, ${message}.`);
  }
  if (parseDateOnly(data.expiryDate) < today)
    throw new AppError("This batch has already expired. Check the expiry date.");
  return data;
}

export async function createMedicine(_: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const { pharmacyId } = user;
  try {
    const data = medicineSchema.parse(Object.fromEntries(formData));
    const stock = readStock(formData, todayIn(user.pharmacy.timezone));

    // both or neither: refused stock must not leave a medicine behind
    const message = await inTransaction(async (tx) => {
      const [added] = await tx
        .insert(medicines)
        .values({ ...data, pharmacyId })
        .onConflictDoNothing()
        .returning();
      const [medicine] = added
        ? [added]
        : await tx
            .select()
            .from(medicines)
            .where(
              and(
                eq(medicines.pharmacyId, pharmacyId),
                sql`lower(${medicines.name}) = lower(${data.name})`,
              ),
            );
      if (!medicine) throw new AppError("Something changed meanwhile. Please try again.");

      if (!stock) {
        if (!added)
          throw new AppError(
            `${medicine.name} is already in your inventory. To add more of it, fill in the stock part of this form too.`,
          );
        return `${medicine.name} added, with no stock yet.`;
      }

      await receiveStockIn(
        tx,
        {
          pharmacyId,
          userId: user.userId,
          userName: user.name,
          keepPrices: user.role !== "owner",
        },
        {
          supplierId: stock.supplierId || undefined,
          lines: [
            {
              medicineId: medicine.id,
              batchNo: stock.batchNo,
              expiryDate: stock.expiryDate,
              quantity: stock.quantity,
              costPrice: toMinor(stock.costPrice),
              sellPrice: toMinor(stock.sellPrice),
            },
          ],
        },
      );
      const amount = units(Number(stock.quantity), medicine.unit);
      return added
        ? `${medicine.name} added with ${amount} in stock.`
        : `${medicine.name} was already in your inventory, so ${amount} went into its stock. Its other details were not changed.`;
    });
    revalidatePath("/", "layout");
    return { ok: true, message };
  } catch (err) {
    return toActionError(err);
  }
}

export async function updateMedicine(_: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireOwner();
  try {
    const medicineId = id.parse(formData.get("medicineId"));
    const data = medicineSchema.parse(Object.fromEntries(formData));
    await assertNameFree(user.pharmacyId, data.name, medicineId);
    const changed = await db()
      .update(medicines)
      .set(data)
      .where(and(eq(medicines.id, medicineId), eq(medicines.pharmacyId, user.pharmacyId)))
      .returning({ id: medicines.id });
    if (changed.length !== 1) throw new AppError("Medicine not found");
    revalidatePath("/", "layout");
    return { ok: true, message: "Saved." };
  } catch (err) {
    return toActionError(err);
  }
}

export async function deleteMedicine(_: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireOwner();
  try {
    const medicineId = id.parse(formData.get("medicineId"));
    const { pharmacyId } = user;
    await inTransaction(async (tx) => {
      // locked first: a stock-in running at the same moment has to finish before we look
      const own = and(eq(medicines.id, medicineId), eq(medicines.pharmacyId, pharmacyId));
      const [medicine] = await tx.select({ id: medicines.id }).from(medicines).where(own).for("update");
      if (!medicine) throw new AppError("Medicine not found");

      const stock = and(eq(batches.pharmacyId, pharmacyId), eq(batches.medicineId, medicineId));
      let used = false;
      // one at a time: a transaction has one connection
      for (const [table, where] of [
        [batches, and(stock, gt(batches.quantity, 0))],
        [saleLines, and(eq(saleLines.pharmacyId, pharmacyId), eq(saleLines.medicineId, medicineId))],
        [purchaseLines, and(eq(purchaseLines.pharmacyId, pharmacyId), eq(purchaseLines.medicineId, medicineId))],
        [adjustments, and(eq(adjustments.pharmacyId, pharmacyId), eq(adjustments.medicineId, medicineId))],
      ] as const) {
        const rows = await tx.select({ one: sql`1` }).from(table).where(where).limit(1);
        used ||= rows.length > 0;
      }
      if (used) throw new AppError("This medicine has stock or history, so it cannot be deleted.");

      await tx.delete(batches).where(stock);
      // its alerts are removed with it by the database
      await tx.delete(medicines).where(own);
    });
    revalidatePath("/", "layout");
  } catch (err) {
    return toActionError(err);
  }
  redirect("/inventory");
}

export async function updateBatch(_: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireOwner();
  try {
    const batchId = id.parse(formData.get("batchId"));
    const { data, error } = z
      .object(stockFields)
      .omit({ quantity: true })
      .safeParse(Object.fromEntries(formData));
    if (error) {
      const { message } = error.issues[0];
      throw new AppError(`${message[0].toUpperCase()}${message.slice(1)}.`);
    }
    const { batchNo } = await correctBatch(user.pharmacyId, {
      batchId,
      batchNo: data.batchNo,
      expiryDate: data.expiryDate,
      costPrice: toMinor(data.costPrice),
      sellPrice: toMinor(data.sellPrice),
    });
    revalidatePath("/", "layout");
    const expired = parseDateOnly(data.expiryDate) < todayIn(user.pharmacy.timezone);
    return {
      ok: true,
      message: expired
        ? `Batch ${batchNo} saved. Its expiry date has passed, so it can no longer be sold.`
        : `Batch ${batchNo} saved.`,
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function adjustBatch(_: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireOwner();
  try {
    const reason = formData.get("reason");
    if (!reason) throw new AppError("Choose a reason.");
    await adjustStock(
      { pharmacyId: user.pharmacyId, userId: user.userId, userName: user.name },
      {
        batchId: String(formData.get("batchId") ?? ""),
        quantity: String(formData.get("quantity") ?? ""),
        reason: String(reason) as "damaged",
        note: String(formData.get("note") ?? "") || undefined,
      },
    );
    revalidatePath("/", "layout");
    return { ok: true, message: "Stock updated." };
  } catch (err) {
    return toActionError(err);
  }
}
