import { z } from "zod";
import { isRealDate } from "@/lib/format";

const amount = z
  .string()
  .trim()
  .regex(/^\d{1,7}(\.\d{1,2})?$/, "enter a price such as 12.50");

/** What a person types for one batch that arrived. */
export const stockFields = {
  batchNo: z.string().trim().min(1, "enter the batch number").max(40),
  expiryDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "enter the expiry date")
    .refine(isRealDate, "that expiry date does not exist"),
  quantity: z.string().regex(/^[1-9]\d{0,6}$/, "enter a whole quantity above zero"),
  costPrice: amount,
  sellPrice: amount,
};
