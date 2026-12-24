"use server";

import { and, eq, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { suppliers } from "@/db/schema";
import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { AppError, toActionError, type ActionState } from "@/lib/errors";
import { idSchema } from "@/lib/ids";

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
    const supplierId = idSchema.optional().parse(formData.get("supplierId") ?? undefined);
    const data = supplierSchema.parse(Object.fromEntries(formData));
    const { pharmacyId } = user;

    const [clash] = await db()
      .select({ name: suppliers.name })
      .from(suppliers)
      .where(
        and(
          eq(suppliers.pharmacyId, pharmacyId),
          sql`lower(${suppliers.name}) = lower(${data.name})`,
          supplierId ? ne(suppliers.id, supplierId) : undefined,
        ),
      );
    if (clash) throw new AppError(`${clash.name} is already in your suppliers.`);

    if (supplierId) {
      const changed = await db()
        .update(suppliers)
        .set(data)
        .where(and(eq(suppliers.id, supplierId), eq(suppliers.pharmacyId, pharmacyId)))
        .returning({ id: suppliers.id });
      if (changed.length !== 1) throw new AppError("Supplier not found");
    } else {
      await db().insert(suppliers).values({ ...data, pharmacyId });
    }
    revalidatePath("/", "layout");
    return { ok: true, message: supplierId ? "Saved." : `${data.name} added.` };
  } catch (err) {
    return toActionError(err);
  }
}
