"use server";

import { revalidatePath } from "next/cache";
import { z, ZodError } from "zod";
import { requireUser } from "@/lib/auth";
import { AppError, toActionError, type ActionState } from "@/lib/errors";
import { parseDateOnly, todayIn, toMinor } from "@/lib/format";
import { stockFields } from "@/lib/stock-form";
import { receiveStock } from "@/services/stock";

const formSchema = z.object({
  supplierId: z.string(),
  invoiceNo: z.string().trim().max(60),
  lines: z
    .array(
      z.object({
        medicineId: z.string().min(1, "choose a medicine"),
        ...stockFields,
      }),
    )
    .min(1, "Add at least one item")
    .max(100),
});

export type PurchaseForm = z.input<typeof formSchema>;

export async function receive(input: PurchaseForm): Promise<ActionState> {
  const user = await requireUser();
  try {
    const data = formSchema.parse(input);
    const today = todayIn(user.pharmacy.timezone);
    data.lines.forEach((l, i) => {
      if (parseDateOnly(l.expiryDate) < today)
        throw new AppError(`Line ${i + 1}: this batch has already expired.`);
    });

    await receiveStock(
      {
        pharmacyId: user.pharmacyId,
        userId: user.userId,
        userName: user.name,
        keepPrices: user.role !== "owner",
      },
      {
        supplierId: data.supplierId || undefined,
        invoiceNo: data.invoiceNo || undefined,
        lines: data.lines.map((l) => ({
          ...l,
          costPrice: toMinor(l.costPrice),
          sellPrice: toMinor(l.sellPrice),
        })),
      },
    );
    revalidatePath("/", "layout");
    const n = data.lines.length;
    return { ok: true, message: `Stock received: ${n} ${n === 1 ? "line" : "lines"} added.` };
  } catch (err) {
    if (err instanceof ZodError) {
      const issue = err.issues[0];
      const line = issue.path[0] === "lines" ? Number(issue.path[1]) : NaN;
      return {
        error: Number.isNaN(line) ? issue.message : `Line ${line + 1}: ${issue.message}.`,
      };
    }
    return toActionError(err);
  }
}
