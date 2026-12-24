"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireOwner } from "@/lib/auth";
import { AppError, toActionError, type ActionState } from "@/lib/errors";
import { Supplier } from "@/models";

const days = z.coerce.number().int("Use a whole number of days").min(0).max(365);

const supplierSchema = z.object({
  name: z.string().trim().min(2, "Enter the supplier name").max(100),
  contactPerson: z.string().trim().max(80),
  phone: z.string().trim().max(30),
  email: z.union([z.literal(""), z.email("Enter a valid email address").max(200)]),
  leadTimeDays: days,
  returnWindowDays: days,
});

/** Creates a supplier, or updates one when `supplierId` is in the form. Owner only. */
export async function saveSupplier(_: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireOwner();
  try {
    const supplierId = z
      .string()
      .regex(/^[a-f0-9]{24}$/i, "Invalid id")
      .optional()
      .parse(formData.get("supplierId") ?? undefined);
    const data = supplierSchema.parse(Object.fromEntries(formData));
    const { pharmacyId } = user;

    const clash = await Supplier.findOne({
      pharmacyId,
      name: data.name,
      ...(supplierId ? { _id: { $ne: supplierId } } : {}),
    })
      .collation({ locale: "en", strength: 2 })
      .lean();
    if (clash) throw new AppError(`${clash.name} is already in your suppliers.`);

    if (supplierId) {
      const res = await Supplier.updateOne({ _id: supplierId, pharmacyId }, { $set: data });
      if (res.matchedCount !== 1) throw new AppError("Supplier not found");
    } else {
      await Supplier.create({ ...data, pharmacyId });
    }
    revalidatePath("/", "layout");
    return { ok: true, message: supplierId ? "Saved." : `${data.name} added.` };
  } catch (err) {
    return toActionError(err);
  }
}
