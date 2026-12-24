import { randomUUID } from "node:crypto";
import { withPurchaseLines, withSaleLines } from "@/db/lines";
import { getInsights } from "@/services/insights";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, lt } from "drizzle-orm";
import { adjustments, batches, medicines, purchases } from "@/db/schema";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { adjustStock, createSale, receiveStock } from "@/services/stock";
import {
  adjustmentsOf,
  batchesOf,
  batchId,
  count,
  line,
  makeMedicine,
  makePharmacy,
  quantities,
  salesOf,
  setupDb,
  stockUp,
  teardownDb,
  expireBatch,
  makeSupplier,
} from "./helpers";

beforeAll(setupDb);
afterAll(teardownDb);

async function fixture() {
  const ctx = await makePharmacy();
  const med = await makeMedicine(ctx, "Paracetamol");
  return { ctx, med };
}

describe("createSale: FEFO", () => {
  it("takes the earliest expiry first and spills into the next batch", async () => {
    const { ctx, med } = await fixture();
    await stockUp(ctx, line(med, "LATE", 300, 10), line(med, "SOON", 30, 5), line(med, "MID", 90, 5));

    const result = await createSale(ctx, { lines: [{ medicineId: med, quantity: 12 }] });

    expect(await quantities(ctx)).toEqual({ SOON: 0, MID: 0, LATE: 8 });
    const [sale] = await salesOf(ctx);
    expect(sale.lines.map((l) => [l.batchNo, l.quantity])).toEqual([
      ["SOON", 5],
      ["MID", 5],
      ["LATE", 2],
    ]);
    expect(result.totalAmount).toBe(12 * 150);
    expect(sale.totalCost).toBe(12 * 100);
    expect(result.billNo).toBe(1);
  });

  it("never sells expired stock", async () => {
    const { ctx, med } = await fixture();
    await stockUp(ctx, line(med, "EXPIRED", 1, 50), line(med, "TODAY", 0, 3));
    await expireBatch(ctx, "EXPIRED", 1);

    await expect(createSale(ctx, { lines: [{ medicineId: med, quantity: 4 }] })).rejects.toThrow(
      /Not enough stock of Paracetamol: 3 available/,
    );
    await createSale(ctx, { lines: [{ medicineId: med, quantity: 3 }] });
    expect(await quantities(ctx)).toEqual({ EXPIRED: 50, TODAY: 0 });
  });

  it("is all or nothing across lines", async () => {
    const { ctx, med } = await fixture();
    const other = await makeMedicine(ctx, "Cetirizine");
    await stockUp(ctx, line(med, "P1", 100, 10), line(other, "C1", 100, 2));

    await expect(
      createSale(ctx, {
        lines: [
          { medicineId: med, quantity: 5 },
          { medicineId: other, quantity: 3 },
        ],
      }),
    ).rejects.toThrow(AppError);

    expect(await quantities(ctx)).toEqual({ P1: 10, C1: 2 });
    expect(await salesOf(ctx)).toHaveLength(0);
  });

  it("merges duplicate lines before checking stock", async () => {
    const { ctx, med } = await fixture();
    await stockUp(ctx, line(med, "P1", 100, 5));
    const twice = [
      { medicineId: med, quantity: 3 },
      { medicineId: med, quantity: 3 },
    ];
    await expect(createSale(ctx, { lines: twice })).rejects.toThrow(/5 available/);
    expect(await quantities(ctx)).toEqual({ P1: 5 });
  });

  it("rejects bad quantities", async () => {
    const { ctx, med } = await fixture();
    await stockUp(ctx, line(med, "P1", 100, 5));
    for (const quantity of [0, -2, 1.5]) {
      await expect(createSale(ctx, { lines: [{ medicineId: med, quantity }] })).rejects.toThrow();
    }
    await expect(createSale(ctx, { lines: [] })).rejects.toThrow();
    expect(await quantities(ctx)).toEqual({ P1: 5 });
  });
});

describe("createSale: concurrency", () => {
  it("30 counters selling 1 unit of 10: exactly 10 succeed", async () => {
    const { ctx, med } = await fixture();
    await stockUp(ctx, line(med, "P1", 100, 10));

    const results = await Promise.allSettled(
      Array.from({ length: 30 }, () => createSale(ctx, { lines: [{ medicineId: med, quantity: 1 }] })),
    );

    const ok = results.filter((r) => r.status === "fulfilled");
    const failed = results.filter((r) => r.status === "rejected");
    expect(ok).toHaveLength(10);
    for (const f of failed) {
      expect(f.reason).toBeInstanceOf(AppError);
      expect(f.reason.message).toMatch(/Not enough stock/);
    }
    expect(await quantities(ctx)).toEqual({ P1: 0 });
    const sales = await salesOf(ctx);
    expect(sales).toHaveLength(10);
    expect(new Set(sales.map((s) => s.billNo)).size).toBe(10);
  });

  it("two counters selling at the same moment both succeed when there is enough", async () => {
    const { ctx, med } = await fixture();
    await stockUp(ctx, line(med, "A", 30, 4), line(med, "B", 60, 6));

    // the second waits for the first, then takes what is really left
    const results = await Promise.allSettled(
      Array.from({ length: 2 }, () => createSale(ctx, { lines: [{ medicineId: med, quantity: 4 }] })),
    );

    expect(results.map((r) => r.status)).toEqual(["fulfilled", "fulfilled"]);
    expect(await quantities(ctx)).toEqual({ A: 0, B: 2 });
  });

  it("sales and deliveries of the same medicines at once do not fail each other", async () => {
    const { ctx, med } = await fixture();
    const other = await makeMedicine(ctx, "Cetirizine");
    await stockUp(ctx, line(med, "P1", 100, 50), line(other, "C1", 100, 50));
    const both = [
      { medicineId: other, quantity: 1 },
      { medicineId: med, quantity: 1 },
    ];

    const results = await Promise.allSettled(
      Array.from({ length: 16 }, (_, i) =>
        i % 2
          ? createSale(ctx, { lines: both })
          : stockUp(ctx, line(med, "P1", 100, 1), line(other, "C1", 100, 1)),
      ),
    );

    expect(results.filter((r) => r.status === "rejected").map((r) => String(r.reason))).toEqual([]);
    expect(await quantities(ctx)).toEqual({ P1: 50, C1: 50 });
  });

  it("multi-unit sales spanning batches never oversell", async () => {
    const { ctx, med } = await fixture();
    await stockUp(ctx, line(med, "A", 30, 4), line(med, "B", 60, 6));

    const results = await Promise.allSettled(
      Array.from({ length: 12 }, () => createSale(ctx, { lines: [{ medicineId: med, quantity: 3 }] })),
    );

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    expect(await quantities(ctx)).toEqual({ A: 0, B: 1 });
    const sales = await salesOf(ctx);
    const sold = sales.flatMap((s) => s.lines).reduce((n, l) => n + l.quantity, 0);
    expect(sold).toBe(9);
    expect(
      await count(batches, and(eq(batches.pharmacyId, ctx.pharmacyId), lt(batches.quantity, 0))),
    ).toBe(0);
  });

  it("opposite line order does not deadlock or oversell", async () => {
    const { ctx, med } = await fixture();
    const other = await makeMedicine(ctx, "Cetirizine");
    await stockUp(ctx, line(med, "P1", 100, 5), line(other, "C1", 100, 5));
    const a = { medicineId: med, quantity: 1 };
    const b = { medicineId: other, quantity: 1 };

    const results = await Promise.allSettled(
      Array.from({ length: 12 }, (_, i) => createSale(ctx, { lines: i % 2 ? [a, b] : [b, a] })),
    );

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(5);
    expect(await quantities(ctx)).toEqual({ P1: 0, C1: 0 });
  });
});

describe("receiveStock", () => {
  it("merges into an existing batch, ignoring letter case", async () => {
    const { ctx, med } = await fixture();
    await stockUp(ctx, line(med, "ab12", 100, 10));
    await stockUp(ctx, line(med, "AB12", 100, 5));
    expect(await quantities(ctx)).toEqual({ AB12: 15 });
    expect(await count(purchases, eq(purchases.pharmacyId, ctx.pharmacyId))).toBe(2);
  });

  it("refuses a different expiry for the same batch and rolls back the whole invoice", async () => {
    const { ctx, med } = await fixture();
    await stockUp(ctx, line(med, "AB12", 100, 10));

    await expect(
      receiveStock(ctx, { lines: [line(med, "NEW1", 100, 7), line(med, "AB12", 101, 5)] }),
    ).rejects.toThrow(/different expiry date/);

    expect(await quantities(ctx)).toEqual({ AB12: 10 });
    expect(await count(purchases, eq(purchases.pharmacyId, ctx.pharmacyId))).toBe(1);
  });

  it("handles two people receiving the same new batch at once", async () => {
    const { ctx, med } = await fixture();
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, () => stockUp(ctx, line(med, "SAME", 100, 5))),
    );
    expect(results.filter((r) => r.status === "rejected").map((r) => String(r.reason))).toEqual([]);
    expect(await quantities(ctx)).toEqual({ SAME: 40 });
  });
});

describe("database rules", () => {
  it("will not delete a medicine that stock still points at", async () => {
    const { ctx, med } = await fixture();
    await stockUp(ctx, line(med, "P1", 100, 1));
    await expect(db().delete(medicines).where(eq(medicines.id, med))).rejects.toMatchObject({
      cause: { code: "23503" },
    });
  });
});

describe("receiveStock: safety", () => {
  it("refuses stock that has already expired", async () => {
    const { ctx, med } = await fixture();
    await expect(stockUp(ctx, line(med, "PAST", -1, 5))).rejects.toThrow(/already expired/);
    expect(await quantities(ctx)).toEqual({});
  });

  it("averages cost and keeps the first supplier while its stock remains", async () => {
    const { ctx, med } = await fixture();
    const first = await makeSupplier(ctx, "First");
    const second = await makeSupplier(ctx, "Second");
    const base = line(med, "MIX", 100, 10);
    await receiveStock(ctx, { supplierId: first, lines: [base] });
    await receiveStock(ctx, { supplierId: second, lines: [{ ...base, quantity: 30, costPrice: 200 }] });

    const [batch] = await batchesOf(ctx);
    expect(batch).toMatchObject({ batchNo: "MIX", quantity: 40, costPrice: 175 });
    expect(batch.supplierId).toBe(first);
  });
});

describe("adjustStock", () => {
  it("removes units and records their cost value", async () => {
    const { ctx, med } = await fixture();
    await stockUp(ctx, line(med, "OLD", 5, 20));
    await expireBatch(ctx, "OLD", 5);
    await adjustStock(ctx, { batchId: await batchId(ctx, "OLD"), quantity: 8, reason: "expired" });

    expect(await quantities(ctx)).toEqual({ OLD: 12 });
    const [adj] = await adjustmentsOf(ctx);
    expect(adj).toMatchObject({ reason: "expired", quantity: 8, value: 800, batchNo: "OLD" });
  });

  it("cannot remove more than the batch holds", async () => {
    const { ctx, med } = await fixture();
    await stockUp(ctx, line(med, "P1", 100, 5));
    await expect(
      adjustStock(ctx, { batchId: await batchId(ctx, "P1"), quantity: 6, reason: "damaged" }),
    ).rejects.toThrow(/Only 5 units/);
    expect(await quantities(ctx)).toEqual({ P1: 5 });
    expect(await count(adjustments, eq(adjustments.pharmacyId, ctx.pharmacyId))).toBe(0);
  });

  it("concurrent adjustments and sales cannot use the same units", async () => {
    const { ctx, med } = await fixture();
    await stockUp(ctx, line(med, "P1", 100, 5));
    const id = await batchId(ctx, "P1");

    const results = await Promise.allSettled([
      ...Array.from({ length: 4 }, () => adjustStock(ctx, { batchId: id, quantity: 2, reason: "damaged" })),
      ...Array.from({ length: 4 }, () => createSale(ctx, { lines: [{ medicineId: med, quantity: 2 }] })),
    ]);

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    expect(await quantities(ctx)).toEqual({ P1: 1 });
  });
});

describe("large shops and tied dates", () => {
  it("adds lines to more bills than one statement has room to list", async () => {
    const many = Array.from({ length: 70_000 }, () => ({ id: randomUUID() }));
    expect(await withSaleLines(randomUUID(), many)).toHaveLength(70_000);
    expect(await withPurchaseLines(randomUUID(), many)).toHaveLength(70_000);
  });

  it("forecasts batches with the same expiry in the order they are sold", async () => {
    const ctx = await makePharmacy("Tied dates");
    const med = await makeMedicine(ctx, "Tiedmed");
    await stockUp(ctx, line(med, "OLDER", 100, 10));
    await stockUp(ctx, line(med, "NEWER", 100, 10));
    // selling rewrites the older row, which must not move it behind the newer one
    await createSale(ctx, { lines: [{ medicineId: med, quantity: 1 }] });

    const insight = (await getInsights(ctx.pharmacyId)).medicines[0];
    expect(insight.batches.map((b) => b.batchNo)).toEqual(["OLDER", "NEWER"]);
  });
});

describe("who may reprice stock", () => {
  it("keeps staff from changing the price of a batch that is already in stock", async () => {
    const ctx = await makePharmacy("Prices");
    const med = await makeMedicine(ctx, "Pricedmed");
    await stockUp(ctx, line(med, "KEPT", 100, 10));
    const [held] = await batchesOf(ctx);
    const again = (sellPrice: number) => ({
      lines: [{ ...line(med, "KEPT", 100, 1), sellPrice }],
    });

    const staff = { ...ctx, keepPrices: true };
    await expect(receiveStock(staff, again(1))).rejects.toThrow("Only the owner");
    await receiveStock(staff, again(held.sellPrice));
    await receiveStock(ctx, again(held.sellPrice + 100));
    expect((await batchesOf(ctx))[0].sellPrice).toBe(held.sellPrice + 100);
  });
});
