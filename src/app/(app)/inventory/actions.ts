"use server";

import mongoose from "mongoose";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireOwner, requireUser } from "@/lib/auth";
import { AppError, toActionError, type ActionState } from "@/lib/errors";
import { Adjustment, Batch, Medicine, Notification, Purchase, Sale } from "@/models";
import { adjustStock } from "@/services/stock";

const id = z.string().regex(/^[a-f0-9]{24}$/i, "Invalid id");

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
  const clash = await Medicine.findOne({
    pharmacyId,
    name,
    ...(exceptId ? { _id: { $ne: exceptId } } : {}),
  })
    .collation({ locale: "en", strength: 2 })
    .lean();
  if (clash) throw new AppError(`${clash.name} is already in your inventory.`);
}

export async function createMedicine(_: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    const data = medicineSchema.parse(Object.fromEntries(formData));
    await assertNameFree(user.pharmacyId, data.name);
    await Medicine.create({ ...data, pharmacyId: user.pharmacyId });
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
    const res = await Medicine.updateOne(
      { _id: medicineId, pharmacyId: user.pharmacyId },
      { $set: data },
    );
    if (res.matchedCount !== 1) throw new AppError("Medicine not found");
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
    // One transaction, deleting first: a stock-in running at the same moment writes to the
    // same medicine, so one of the two is retried and no orphan batch can be left behind.
    await mongoose.connection.transaction(async (session) => {
      const res = await Medicine.deleteOne({ _id: medicineId, pharmacyId }, { session });
      if (res.deletedCount !== 1) throw new AppError("Medicine not found");
      // one at a time: a transaction session cannot run queries in parallel
      const used =
        (await Batch.exists({ pharmacyId, medicineId, quantity: { $gt: 0 } }).session(session)) ||
        (await Sale.exists({ pharmacyId, "lines.medicineId": medicineId }).session(session)) ||
        (await Purchase.exists({ pharmacyId, "lines.medicineId": medicineId }).session(session)) ||
        (await Adjustment.exists({ pharmacyId, medicineId }).session(session));
      if (used) throw new AppError("This medicine has stock or history, so it cannot be deleted.");
      await Batch.deleteMany({ pharmacyId, medicineId }, { session });
      await Notification.deleteMany({ pharmacyId, medicineId }, { session });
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
