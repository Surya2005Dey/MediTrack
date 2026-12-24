"use server";

import { revalidatePath } from "next/cache";
import { z, ZodError } from "zod";
import { requireUser } from "@/lib/auth";
import { AppError, toActionError, type ActionState } from "@/lib/errors";
import { isRealDate, parseDateOnly, todayIn, toMinor } from "@/lib/format";
import { receiveStock } from "@/services/stock";

const amount = z
  .string()
  .trim()
  .regex(/^\d{1,7}(\.\d{1,2})?$/, "enter a price such as 12.50");

const formSchema = z.object({
  supplierId: z.string(),
  invoiceNo: z.string().trim().max(60),
  lines: z
    .array(
      z.object({
        medicineId: z.string().min(1, "choose a medicine"),
        batchNo: z.string().trim().min(1, "enter the batch number").max(40),
        expiryDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/, "enter the expiry date")
          .refine(isRealDate, "that expiry date does not exist"),
        quantity: z.string().regex(/^[1-9]\d{0,6}$/, "enter a whole quantity above zero"),
        costPrice: amount,
        sellPrice: amount,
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
