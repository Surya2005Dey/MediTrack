import { randomUUID } from "node:crypto";
import { and, asc, eq, sql, type SQL } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { PgTable } from "drizzle-orm/pg-core";
import { withSaleLines } from "@/db/lines";
import {
  adjustments,
  batches,
  medicines,
  pharmacies,
  sales,
  suppliers,
  users,
} from "@/db/schema";
import { closeDb, db } from "@/lib/db";
import { addDays, todayIn, toDateInput } from "@/lib/format";
import { receiveStock, type Ctx } from "@/services/stock";

export async function setupDb() {
  // never wipe anything but a test database
  const { rows } = await db().execute<{ name: string }>(sql`select current_database() as name`);
  if (!rows[0].name.endsWith("_test"))
    throw new Error(`Refusing to clear database "${rows[0].name}"`);
  await migrate(db(), { migrationsFolder: "drizzle" });
  // everything else belongs to a pharmacy and goes with it
  await db().execute(sql`truncate table pharmacies, throttles cascade`);
}

export const teardownDb = closeDb;

export async function makePharmacy(name = "Test Pharmacy") {
  const [pharmacy] = await db().insert(pharmacies).values({ name }).returning();
  const ctx: Ctx = {
    pharmacyId: pharmacy.id,
    userId: randomUUID(),
    userName: `${name} user`,
  };
  return ctx;
}

export async function makeMedicine(ctx: Ctx, name: string, reorderLevel = 0) {
  const [medicine] = await db()
    .insert(medicines)
    .values({ pharmacyId: ctx.pharmacyId, name, reorderLevel })
    .returning();
  return medicine.id;
}

export async function makeSupplier(ctx: Ctx, name: string, returnWindowDays = 60) {
  const [supplier] = await db()
    .insert(suppliers)
    .values({ pharmacyId: ctx.pharmacyId, name, returnWindowDays })
    .returning();
  return supplier.id;
}

/** "YYYY-MM-DD" relative to today in the default pharmacy timezone */
export const dateIn = (days: number) => toDateInput(addDays(todayIn(), days));

export function line(medicineId: string, batchNo: string, days: number, quantity: number) {
  return { medicineId, batchNo, expiryDate: dateIn(days), quantity, costPrice: 100, sellPrice: 150 };
}

export async function stockUp(ctx: Ctx, ...lines: ReturnType<typeof line>[]) {
  return receiveStock(ctx, { lines });
}

const batchNamed = (ctx: Ctx, batchNo: string) =>
  and(eq(batches.pharmacyId, ctx.pharmacyId), eq(batches.batchNo, batchNo));

/** receiveStock refuses expired stock, so tests age the batch after receiving it */
export async function expireBatch(ctx: Ctx, batchNo: string, daysAgo: number) {
  await db()
    .update(batches)
    .set({ expiryDate: addDays(todayIn(), -daysAgo) })
    .where(batchNamed(ctx, batchNo));
}

export const batchesOf = (ctx: Ctx) =>
  db().select().from(batches).where(eq(batches.pharmacyId, ctx.pharmacyId));

/** batchNo -> quantity */
export async function quantities(ctx: Ctx): Promise<Record<string, number>> {
  return Object.fromEntries((await batchesOf(ctx)).map((b) => [b.batchNo, b.quantity]));
}

export async function batchId(ctx: Ctx, batchNo: string) {
  const [batch] = await db().select().from(batches).where(batchNamed(ctx, batchNo));
  return batch.id;
}

export const salesOf = async (ctx: Ctx) =>
  withSaleLines(
    ctx.pharmacyId,
    await db()
      .select()
      .from(sales)
      .where(eq(sales.pharmacyId, ctx.pharmacyId))
      .orderBy(asc(sales.billNo)),
  );

export const adjustmentsOf = (ctx: Ctx) =>
  db().select().from(adjustments).where(eq(adjustments.pharmacyId, ctx.pharmacyId));

export const count = (table: PgTable, where?: SQL) => db().$count(table, where);

export async function userById(id: string) {
  const [user] = await db().select().from(users).where(eq(users.id, id));
  return user;
}

export async function userByEmail(email: string) {
  const [user] = await db().select().from(users).where(eq(users.email, email));
  return user;
}

export async function pharmacyById(id: string) {
  const [pharmacy] = await db().select().from(pharmacies).where(eq(pharmacies.id, id));
  return pharmacy;
}
