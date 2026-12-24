import { describe, expect, it } from "vitest";
import { addDays } from "@/lib/format";
import { dailyVelocity, forecastMedicine, type BatchInput } from "@/lib/forecast";

const today = new Date("2027-01-01T00:00:00.000Z");

function batch(id: string, inDays: number, quantity: number, extra: Partial<BatchInput> = {}): BatchInput {
  return { id, batchNo: id, expiryDate: addDays(today, inDays), quantity, costPrice: 100, sellPrice: 150, ...extra };
}

/** 300 units in 30 days = 10 a day */
function forecast(batches: BatchInput[], extra: Partial<Parameters<typeof forecastMedicine>[0]> = {}) {
  return forecastMedicine({
    batches,
    unitsSold: 300,
    historyDays: 30,
    today,
    reorderLevel: 0,
    leadTimeDays: 3,
    coverDays: 30,
    ...extra,
  });
}

describe("dailyVelocity", () => {
  it("clamps the window between 7 and 30 days", () => {
    expect(dailyVelocity(70, 1)).toBe(10);
    expect(dailyVelocity(150, 15)).toBe(10);
    expect(dailyVelocity(300, 365)).toBe(10);
  });
});

describe("expiry risk (FEFO demand allocation)", () => {
  it("gives demand to the earliest batch first", () => {
    // input deliberately out of order
    const f = forecast([batch("B2", 19, 200), batch("B3", 400, 100), batch("B1", 9, 150)]);
    expect(f.batches.map((b) => b.id)).toEqual(["B1", "B2", "B3"]);
    // B1: 10 selling days -> 100 sold, 50 left. B2: 200 demand - 100 taken -> 100 sold.
    expect(f.batches.map((b) => b.atRiskQty)).toEqual([50, 100, 0]);
    expect(f.atRiskQty).toBe(150);
    expect(f.atRiskValue).toBe(15_000);
    expect(f.stock).toBe(450);
  });

  it("does not predict risk beyond the horizon", () => {
    expect(forecast([batch("FAR", 181, 100_000)]).atRiskQty).toBe(0);
    expect(forecast([batch("NEAR", 180, 100_000)]).atRiskQty).toBeGreaterThan(0);
  });

  it("treats expired stock separately and lets today's batch still sell", () => {
    const f = forecast([batch("OLD", -1, 40), batch("TODAY", 0, 25)]);
    const [old, last] = f.batches;
    expect(old.expired).toBe(true);
    expect(old.atRiskQty).toBe(40);
    expect(last.expired).toBe(false);
    expect(last.atRiskQty).toBe(15);
    expect(f.stock).toBe(25);
    expect(f.expiredQty).toBe(40);
    expect(f.atRiskQty).toBe(15); // expired units are not counted again
  });

  it("waits for history before calling unsold stock at risk", () => {
    const fresh = forecast([batch("A", 30, 50)], { unitsSold: 0, historyDays: 3 });
    expect(fresh.atRiskQty).toBe(0);
    expect(fresh.overstock).toBe(false);
    const stale = forecast([batch("A", 30, 50)], { unitsSold: 0, historyDays: 30 });
    expect(stale.atRiskQty).toBe(50);
    expect(stale.daysOfStock).toBeNull();
  });
});

describe("supplier return window", () => {
  it("computes the last day to return", () => {
    const [b] = forecast([batch("A", 100, 5000, { returnWindowDays: 30 })]).batches;
    expect(b.returnBy).toEqual(addDays(today, 70));
    expect(b.daysToReturn).toBe(70);
  });

  it("goes negative once the window has closed", () => {
    const [b] = forecast([batch("A", 20, 500, { returnWindowDays: 60 })]).batches;
    expect(b.daysToReturn).toBe(-40);
  });

  it("is undefined without a supplier window", () => {
    const [b] = forecast([batch("A", 20, 500)]).batches;
    expect(b.returnBy).toBeUndefined();
    expect(b.daysToReturn).toBeUndefined();
  });
});

describe("reorder", () => {
  it("covers lead time plus cover days", () => {
    const f = forecast([batch("A", 400, 25)], { reorderLevel: 20 });
    expect(f.reorderPoint).toBe(30);
    expect(f.lowStock).toBe(true);
    expect(f.suggestedOrder).toBe(305); // 10 * 33 - 25
  });

  it("ignores stock that will expire unsold", () => {
    const f = forecast([batch("A", 1, 100)]);
    expect(f.atRiskQty).toBe(80);
    expect(f.lowStock).toBe(true);
    expect(f.suggestedOrder).toBe(310); // 330 - 20 usable
  });

  it("suggests nothing when stock is comfortable and flags overstock", () => {
    const ok = forecast([batch("A", 400, 500)]);
    expect(ok.lowStock).toBe(false);
    expect(ok.suggestedOrder).toBe(0);
    expect(ok.overstock).toBe(false);
    expect(forecast([batch("A", 400, 2000)]).overstock).toBe(true);
  });

  it("uses the manual reorder level when nothing is selling", () => {
    const f = forecast([batch("A", 400, 4)], { unitsSold: 0, reorderLevel: 10 });
    expect(f.lowStock).toBe(true);
    expect(f.suggestedOrder).toBe(16); // 2 * 10 - 4
  });
});

describe("unsold stock", () => {
  it("is not also flagged for reorder when nothing has ever sold", () => {
    const f = forecastMedicine({
      batches: [{ id: "1", batchNo: "V1", expiryDate: new Date("2027-06-01"), quantity: 80, costPrice: 100, sellPrice: 150 }],
      unitsSold: 0,
      historyDays: 30,
      today: new Date("2027-01-01"),
      reorderLevel: 20,
      leadTimeDays: 3,
      coverDays: 30,
    });
    expect(f.atRiskQty).toBe(80);
    expect(f.lowStock).toBe(false);
    expect(f.suggestedOrder).toBe(0);
  });
});

describe("sold-out stock", () => {
  it("stays flagged long after the last sale, even with no minimum set", () => {
    const f = forecastMedicine({
      batches: [],
      unitsSold: 0,
      everSold: true,
      historyDays: 90,
      today: new Date("2027-01-01"),
      reorderLevel: 0,
      leadTimeDays: 14,
      coverDays: 30,
    });
    expect(f.lowStock).toBe(true);
  });
});
