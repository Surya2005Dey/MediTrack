import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { medicines, pharmacies, sales } from "@/db/schema";
import { db } from "@/lib/db";
import { createDemoWorkspace } from "@/lib/demo";
import { getInsights } from "@/services/insights";
import { createSale } from "@/services/stock";
import { count, makePharmacy, pharmacyById, setupDb, teardownDb, userById } from "./helpers";

beforeAll(setupDb);
afterAll(teardownDb);

describe("demo workspace", () => {
  it("produces every kind of action", async () => {
    const userId = await createDemoWorkspace("owner");
    const user = await userById(userId);
    expect(user?.role).toBe("owner");

    const { actions, totals } = await getInsights(user.pharmacyId);
    const byType = Map.groupBy(actions, (a) => a.type);
    const names = (type: (typeof actions)[number]["type"]) =>
      (byType.get(type) ?? []).map((a) => a.title).join(" | ");

    expect(names("write_off")).toContain("ORS Sachet");
    expect(names("return")).toContain("Amoxicillin");
    expect(names("sell_first")).toContain("Insulin");
    expect(names("reorder")).toContain("Cetirizine");
    expect(names("stop_buying")).not.toBe("");
    expect(new Set(actions.map((a) => a.id)).size).toBe(actions.length);
    expect(totals.atRiskValue).toBeGreaterThan(0);
    expect(totals.expiredValue).toBeGreaterThan(0);
    expect(totals.stockValue).toBeGreaterThan(totals.atRiskValue);
  });

  it("can sign in as staff and keeps bill numbers going", async () => {
    const userId = await createDemoWorkspace("staff");
    const user = await userById(userId);
    expect(user?.role).toBe("staff");
    const { pharmacyId } = user;

    const before = await count(sales, eq(sales.pharmacyId, pharmacyId));
    expect((await pharmacyById(pharmacyId)).billSeq).toBe(before);
    const [medicine] = await db()
      .select()
      .from(medicines)
      .where(and(eq(medicines.pharmacyId, pharmacyId), eq(medicines.name, "Metformin 500")));
    const sale = await createSale(
      { pharmacyId, userId, userName: user.name },
      { lines: [{ medicineId: medicine.id, quantity: 1 }] },
    );
    expect(sale.billNo).toBe(before + 1);
  });

  it("removes demos older than a day with everything they own, and nothing else", async () => {
    const old = await userById(await createDemoWorkspace("owner"));
    const real = await makePharmacy("Real");
    const twoDaysAgo = sql`now() - interval '2 days'`;
    for (const id of [old.pharmacyId, real.pharmacyId])
      await db().update(pharmacies).set({ createdAt: twoDaysAgo }).where(eq(pharmacies.id, id));

    const tables = [
      "users",
      "suppliers",
      "medicines",
      "batches",
      "sales",
      "sale_lines",
      "notifications",
    ];
    const rowsOfOld = async () => {
      const found: Record<string, number> = {};
      for (const table of tables) {
        const { rows } = await db().execute<{ n: number }>(
          sql`select count(*)::int as n from ${sql.identifier(table)} where pharmacy_id = ${old.pharmacyId}`,
        );
        found[table] = rows[0].n;
      }
      return found;
    };
    for (const n of Object.values(await rowsOfOld())) expect(n).toBeGreaterThan(0);

    await createDemoWorkspace("owner");

    expect(await pharmacyById(old.pharmacyId)).toBeUndefined();
    for (const n of Object.values(await rowsOfOld())) expect(n).toBe(0);
    expect(await pharmacyById(real.pharmacyId)).toBeDefined();
  });
});
