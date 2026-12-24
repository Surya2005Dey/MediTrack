import { and, asc, eq, sql, type AnyColumn } from "drizzle-orm";
import {
  purchaseLines,
  saleLines,
  type Purchase,
  type PurchaseLine,
  type Sale,
  type SaleLine,
} from "@/db/schema";
import { db } from "@/lib/db";

// one parameter for the whole list: a statement has room for only 65,535 of them
const anyOf = (column: AnyColumn, ids: string[]) => sql`${column} = any(${sql.param(ids)}::uuid[])`;

function attach<R extends { id: string }, L>(records: R[], lines: L[], parent: (line: L) => string) {
  const byParent = Map.groupBy(lines, parent);
  return records.map((r) => ({ ...r, lines: byParent.get(r.id) ?? [] }));
}

/** Adds each bill's lines, in the order they were rung up. */
export async function withSaleLines<S extends Pick<Sale, "id">>(pharmacyId: string, sales: S[]) {
  const lines: SaleLine[] = sales.length
    ? await db()
        .select()
        .from(saleLines)
        .where(
          and(
            eq(saleLines.pharmacyId, pharmacyId),
            anyOf(saleLines.saleId, sales.map((s) => s.id)),
          ),
        )
        .orderBy(asc(saleLines.lineNo))
    : [];
  return attach(sales, lines, (l) => l.saleId);
}

/** Adds each delivery's lines, in the order they were entered. */
export async function withPurchaseLines<P extends Pick<Purchase, "id">>(
  pharmacyId: string,
  purchases: P[],
) {
  const lines: PurchaseLine[] = purchases.length
    ? await db()
        .select()
        .from(purchaseLines)
        .where(
          and(
            eq(purchaseLines.pharmacyId, pharmacyId),
            anyOf(purchaseLines.purchaseId, purchases.map((p) => p.id)),
          ),
        )
        .orderBy(asc(purchaseLines.lineNo))
    : [];
  return attach(purchases, lines, (l) => l.purchaseId);
}
