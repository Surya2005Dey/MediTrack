"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireOwner } from "@/lib/auth";
import { toActionError, type ActionState } from "@/lib/errors";
import { Pharmacy } from "@/models";

const settingsSchema = z.object({
  name: z.string().trim().min(2).max(100),
  phone: z.string().trim().max(30),
  address: z.string().trim().max(300),
  currency: z.enum(["INR", "USD", "EUR", "GBP", "BDT", "NPR", "PKR", "LKR"]),
  timezone: z.string().max(60).refine(isTimeZone, "Unknown timezone"),
  expiryAlertDays: z.coerce.number().int().min(1).max(365),
  coverDays: z.coerce.number().int().min(1).max(180),
});

function isTimeZone(value: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export async function updateSettings(_: ActionState, formData: FormData): Promise<ActionState> {
  const owner = await requireOwner();
  try {
    const data = settingsSchema.parse(Object.fromEntries(formData));
    await Pharmacy.updateOne({ _id: owner.pharmacyId }, data, { runValidators: true });
    revalidatePath("/", "layout");
    return { ok: true, message: "Settings saved." };
  } catch (err) {
    return toActionError(err);
  }
}
