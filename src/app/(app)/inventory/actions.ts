"use server";

import { and, eq, gt, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { adjustments, batches, medicines, purchaseLines, saleLines } from "@/db/schema";
import { requireOwner, requireUser } from "@/lib/auth";
import { db, inTransaction } from "@/lib/db";
import { AppError, toActionError, type ActionState } from "@/lib/errors";
import { idSchema as id } from "@/lib/ids";
import { adjustStock } from "@/services/stock";

const medicineSchema = z.object({
  name: z.string().trim().min(2, "Enter the medicine name").max(100),
  genericName: z.string().trim().max(100),
  form: z.string().trim().min(1).max(30),
  unit: z.string().trim().min(1, "Enter a unit such as tablet").max(20),
  shelf: z.string().trim().max(30),
  reorderLevel: z.coerce.number().int("Use a whole number").min(0).max(1_000_000),
});

/** Names are unique per pharmacy, ignoring upper and lower case. */
async function assertNameFree(pharmacyId: string, name: string, exceptId?: string) {
  const [clash] = await db()
    .select({ name: medicines.name })
    .from(medicines)
    .where(
      and(
        eq(medicines.pharmacyId, pharmacyId),
        sql`lower(${medicines.name}) = lower(${name})`,
        exceptId ? ne(medicines.id, exceptId) : undefined,
      ),
    );
  if (clash) throw new AppError(`${clash.name} is already in your inventory.`);
}

export async function createMedicine(_: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    const data = medicineSchema.parse(Object.fromEntries(formData));
    await assertNameFree(user.pharmacyId, data.name);
    await db().insert(medicines).values({ ...data, pharmacyId: user.pharmacyId });
    revalidatePath("/", "layout");
    return { ok: true, message: `${data.name} added. Receive stock under "Stock in".` };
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
