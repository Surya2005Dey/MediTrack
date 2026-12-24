import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { adjustments, batches, purchases, saleLines, sales, suppliers } from "@/db/schema";
import { db } from "@/lib/db";
import { getInsights } from "@/services/insights";
import { adjustStock, createSale, receiveStock, type Ctx } from "@/services/stock";
import {
  batchId,
  count,
  line,
  makeMedicine,
  makePharmacy,
  makeSupplier,
  quantities,
  salesOf,
  setupDb,
  stockUp,
  teardownDb,
  expireBatch,
} from "./helpers";

let a: Ctx;
let b: Ctx;
let aMed: string;
let bMed: string;
let aSupplier: string;

beforeAll(async () => {
  await setupDb();
  a = await makePharmacy("A");
  b = await makePharmacy("B");
  aMed = await makeMedicine(a, "Paracetamol", 500);
  bMed = await makeMedicine(b, "Paracetamol");
  aSupplier = await makeSupplier(a, "A Supplier");
  await stockUp(a, line(aMed, "A-BATCH", 3, 9), line(aMed, "A-GOOD", 200, 20));
  await expireBatch(a, "A-BATCH", 3);
  await stockUp(b, line(bMed, "B-BATCH", 200, 4));
});
afterAll(teardownDb);

const untouched = async () => {
  expect(await quantities(a)).toEqual({ "A-BATCH": 9, "A-GOOD": 20 });
  expect(await salesOf(a)).toHaveLength(0);
};

describe("pharmacy B cannot reach pharmacy A", () => {
  it("cannot sell A's medicine", async () => {
    await expect(createSale(b, { lines: [{ medicineId: aMed, quantity: 1 }] })).rejects.toThrow(
      "Medicine not found",
    );
    await untouched();
    expect(await salesOf(b)).toHaveLength(0);
  });

  it("cannot receive into A's medicine", async () => {
    await expect(receiveStock(b, { lines: [line(aMed, "A-GOOD", 200, 5)] })).rejects.toThrow(
      "Medicine not found",
    );
    await untouched();
  });

  it("cannot use A's supplier", async () => {
    await expect(
      receiveStock(b, { supplierId: aSupplier, lines: [line(bMed, "B2", 100, 5)] }),
    ).rejects.toThrow("Supplier not found");
    expect(await quantities(b)).toEqual({ "B-BATCH": 4 });
    expect(await count(purchases, eq(purchases.pharmacyId, b.pharmacyId))).toBe(1);
  });

  it("cannot adjust A's batch", async () => {
    await expect(
      adjustStock(b, { batchId: await batchId(a, "A-GOOD"), quantity: 1, reason: "damaged" }),
    ).rejects.toThrow("Batch not found");
    await untouched();
    expect(await count(adjustments)).toBe(0);
  });

  it("ignores a pharmacyId smuggled into the input", async () => {
    const forged = { pharmacyId: a.pharmacyId, lines: [{ medicineId: bMed, quantity: 1 }] };
    await createSale(b, forged);
    await untouched();
    expect(await salesOf(b)).toHaveLength(1);
  });

  it("does not see A's data in insights", async () => {
    const mine = await getInsights(b.pharmacyId);
    expect(mine.medicines.map((m) => m.medicineId)).toEqual([bMed]);
    expect(mine.medicines.flatMap((m) => m.batches.map((x) => x.batchNo))).toEqual(["B-BATCH"]);
    expect(mine.actions.every((x) => x.medicineId === bMed)).toBe(true);
    expect(mine.totals.expiredValue).toBe(0);

    const theirs = await getInsights(a.pharmacyId);
    expect(theirs.totals.expiredValue).toBe(900);
    expect(theirs.medicines.map((m) => m.medicineId)).toEqual([aMed]);
  });
});

/* The application filters every query, and the database refuses a mix-up as well. */
describe("the database itself refuses links between pharmacies", () => {
  const foreignKey = { cause: { code: "23503" } };
  const batch = () => ({
    batchNo: "X1",
    expiryDate: new Date("2030-01-01"),
    quantity: 1,
    costPrice: 1,
    sellPrice: 2,
  });

  it("a batch for another pharmacy's medicine or supplier", async () => {
    await expect(
      db().insert(batches).values({ ...batch(), pharmacyId: b.pharmacyId, medicineId: aMed }),
    ).rejects.toMatchObject(foreignKey);
    await expect(
      db()
        .insert(batches)
        .values({ ...batch(), pharmacyId: b.pharmacyId, medicineId: bMed, supplierId: aSupplier }),
    ).rejects.toMatchObject(foreignKey);
    const [own] = await db().select().from(suppliers).where(eq(suppliers.id, aSupplier));
    expect(own.pharmacyId).toBe(a.pharmacyId);
  });

  it("a bill line that uses another pharmacy's batch", async () => {
    const [bill] = await db()
      .insert(sales)
      .values({
        pharmacyId: b.pharmacyId,
        billNo: 9999,
        totalAmount: 1,
        totalCost: 1,
        createdBy: b.userId,
        createdByName: b.userName,
      })
      .returning();
    await expect(
      db()
        .insert(saleLines)
        .values({
          ...batch(),
          saleId: bill.id,
          pharmacyId: b.pharmacyId,
          lineNo: 1,
          medicineId: bMed,
          batchId: await batchId(a, "A-GOOD"),
          medicineName: "x",
        }),
    ).rejects.toMatchObject(foreignKey);
    await db().delete(sales).where(eq(sales.id, bill.id));
  });

  it("a stock level below zero", async () => {
    await expect(
      db().update(batches).set({ quantity: -1 }).where(eq(batches.medicineId, bMed)),
    ).rejects.toMatchObject({ cause: { code: "23514" } });
  });
});
