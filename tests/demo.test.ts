import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDemoWorkspace } from "@/lib/demo";
import { Medicine, Pharmacy, Sale, User } from "@/models";
import { getInsights } from "@/services/insights";
import { createSale } from "@/services/stock";
import { setupDb, teardownDb } from "./helpers";

beforeAll(setupDb);
afterAll(teardownDb);

describe("demo workspace", () => {
  it("produces every kind of action", async () => {
    const userId = await createDemoWorkspace("owner");
    const user = await User.findById(userId).lean();
    expect(user?.role).toBe("owner");

    const { actions, totals } = await getInsights(String(user!.pharmacyId));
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
    const user = await User.findById(userId).lean();
    expect(user?.role).toBe("staff");
    const pharmacyId = String(user!.pharmacyId);

    const before = await Sale.countDocuments({ pharmacyId });
    expect((await Pharmacy.findById(pharmacyId).lean())?.billSeq).toBe(before);
    const medicine = await Medicine.findOne({ pharmacyId, name: "Metformin 500" }).lean();
    const sale = await createSale(
      { pharmacyId, userId, userName: user!.name },
      { lines: [{ medicineId: String(medicine!._id), quantity: 1 }] },
    );
    expect(sale.billNo).toBe(before + 1);
  });
});
