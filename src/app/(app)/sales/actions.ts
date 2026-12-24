"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { toActionError } from "@/lib/errors";
import { createSale } from "@/services/stock";

export type SellResult =
  | { ok: true; saleId: string; billNo: number; totalAmount: number }
  | { ok: false; error: string };

/** Only medicine ids and quantities are read from the client. Prices and batches are chosen on the server. */
export async function sellAction(input: {
  customerName?: string;
  lines: { medicineId: string; quantity: number }[];
}): Promise<SellResult> {
  const user = await requireUser();
  try {
    const sale = await createSale(
      { pharmacyId: user.pharmacyId, userId: user.userId, userName: user.name },
      input,
    );
    revalidatePath("/sales");
    return { ok: true, ...sale };
  } catch (err) {
    // refresh the counter so it shows what is really on the shelf now
    revalidatePath("/sales");
    return { ok: false, error: toActionError(err).error ?? "The sale was not saved." };
  }
}
