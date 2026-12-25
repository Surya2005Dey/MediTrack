/* Inventory, stock-in and sale server actions. */
import { revalidated } from "./next-runtime";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  adjustBatch,
  createMedicine,
  deleteMedicine,
  updateBatch,
  updateMedicine,
} from "@/app/(app)/inventory/actions";
import { receive, type PurchaseForm } from "@/app/(app)/purchases/actions";
import { sellAction } from "@/app/(app)/sales/actions";
import { asc, eq } from "drizzle-orm";
import {
  adjustments,
  batches,
  medicines,
  notifications,
  purchases,
  sales,
} from "@/db/schema";
import { db } from "@/lib/db";
import { toDateInput } from "@/lib/format";
import { getInsights } from "@/services/insights";
import { adjustStock, createSale } from "@/services/stock";
import {
  form,
  makeTenant,
  redirectOf,
  signInAs,
  snapshot,
  type Tenant,
} from "./app-helpers";
import {
  adjustmentsOf,
  batchesOf,
  batchId,
  count,
  dateIn,
  line,
  makeMedicine,
  makeSupplier,
  quantities,
  salesOf,
  setupDb,
  stockUp,
  teardownDb,
} from "./helpers";

let a: Tenant;
let b: Tenant;

const medicinesOf = (t: Tenant) =>
  db()
    .select()
    .from(medicines)
    .where(eq(medicines.pharmacyId, t.pharmacyId))
    .orderBy(asc(medicines.createdAt));
const medicineCount = (t: Tenant) => count(medicines, eq(medicines.pharmacyId, t.pharmacyId));
const medicineById = async (id: string) =>
  (await db().select().from(medicines).where(eq(medicines.id, id)))[0];
const purchasesOf = (t: Tenant) =>
  db()
    .select()
    .from(purchases)
    .where(eq(purchases.pharmacyId, t.pharmacyId))
    .orderBy(asc(purchases.createdAt));

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(async () => {
  a = await makeTenant("A");
  b = await makeTenant("B");
  revalidated.length = 0;
});

const fields = (changes: Record<string, string | number> = {}) =>
  form({
    name: "Dolo 650",
    genericName: "Paracetamol",
    form: "Tablet",
    unit: "tablet",
    shelf: "A1",
    reorderLevel: 20,
    ...changes,
  });

describe("createMedicine", () => {
  it.each(["owner", "staff"] as const)("%s can add a medicine to their own pharmacy", async (role) => {
    await signInAs(a[role]);
    const state = await createMedicine({}, fields({ pharmacyId: b.pharmacyId, name: "  Dolo 650 " }));
    expect(state).toMatchObject({ ok: true, message: expect.stringContaining("Dolo 650 added") });
    const [saved] = await medicinesOf(a);
    expect(saved).toMatchObject({ name: "Dolo 650", reorderLevel: 20, shelf: "A1" });
    expect(await medicineCount(b)).toBe(0);
    expect(revalidated).toContainEqual(["/", "layout"]);
  });

  it.each([
    ["short name", { name: "x" }, /Enter the medicine name/],
    ["missing unit", { unit: " " }, /Enter a unit/],
    ["quantity typed as the unit", { unit: "18 tablet" }, /only a word/],
    ["negative reorder level", { reorderLevel: -1 }, /^Check the reorder level\./],
    ["fractional reorder level", { reorderLevel: 2.5 }, /Use a whole number/],
    ["text reorder level", { reorderLevel: "many" }, /^Check the reorder level\./],
    ["huge reorder level", { reorderLevel: 1_000_001 }, /^Check the reorder level\./],
  ])("rejects a %s", async (_label, changes, message) => {
    await signInAs(a.owner);
    const state = await createMedicine({}, fields(changes));
    expect(state.error).toMatch(message);
    expect(await medicineCount(a)).toBe(0);
  });

  it("keeps names unique per pharmacy, ignoring case", async () => {
    await signInAs(a.owner);
    await createMedicine({}, fields());
    expect((await createMedicine({}, fields({ name: "DOLO 650" }))).error).toMatch(
      /^Dolo 650 is already in your inventory\. To add more of it/,
    );
    expect(await medicineCount(a)).toBe(1);
    await signInAs(b.owner);
    expect((await createMedicine({}, fields())).ok).toBe(true);
  });

  it("keeps names unique when they are added at the same moment", async () => {
    await signInAs(a.owner);
    await Promise.all(
      ["Race Drug", "RACE DRUG", "race drug", "Race drug", "race Drug", "RACE drug"].map((name) =>
        createMedicine({}, fields({ name })),
      ),
    );
    expect(await medicineCount(a)).toBe(1);
  });
});

describe("a medicine whose stock was never entered", () => {
  const seen = async () => {
    const { medicines: list, actions } = await getInsights(a.pharmacyId);
    return { never: list[0].neverStocked, types: actions.map((x) => x.type) };
  };

  it("asks for its stock, and only says to reorder once real stock has run out", async () => {
    await signInAs(a.owner);
    await createMedicine({}, fields());
    expect(await seen()).toEqual({ never: true, types: ["add_stock"] });

    const { id } = (await medicinesOf(a))[0];
    await stockUp(a, line(id, "B1", 200, 5));
    expect(await seen()).toEqual({ never: false, types: ["reorder"] });

    await sellAction({ lines: [{ medicineId: id, quantity: 5 }] });
    expect(await seen()).toEqual({ never: false, types: ["reorder"] });
  });
});

describe("createMedicine with stock", () => {
  const stock = (changes: Record<string, string | number> = {}) =>
    fields({
      quantity: 18,
      expiryDate: dateIn(200),
      batchNo: "pan1",
      costPrice: "1.25",
      sellPrice: "2",
      supplierId: "",
      ...changes,
    });

  it("adds the medicine and its first batch together", async () => {
    await signInAs(a.staff);
    const state = await createMedicine({}, stock());
    expect(state).toEqual({ ok: true, message: "Dolo 650 added with 18 tablets in stock." });
    const [batch] = await batchesOf(a);
    expect(batch).toMatchObject({ batchNo: "PAN1", quantity: 18, costPrice: 125, sellPrice: 200 });
    expect(toDateInput(batch.expiryDate)).toBe(dateIn(200));
  });

  it("puts the stock into a medicine that is already there, and leaves its details alone", async () => {
    await signInAs(a.owner);
    await createMedicine({}, fields());
    const state = await createMedicine({}, stock({ name: "dolo 650", shelf: "Z9" }));
    expect(state.message).toMatch(/^Dolo 650 was already in your inventory, so 18 tablets went/);
    await createMedicine({}, stock({ quantity: 2 }));
    expect(await medicineCount(a)).toBe(1);
    expect((await medicinesOf(a))[0].shelf).toBe("A1");
    expect((await batchesOf(a)).map((b) => b.quantity)).toEqual([20]);
  });

  it("never touches another pharmacy's medicine or supplier", async () => {
    await signInAs(b.owner);
    await createMedicine({}, stock());
    const theirSupplier = await makeSupplier(b, "Theirs");
    await signInAs(a.owner);
    const before = await snapshot();
    expect((await createMedicine({}, stock({ supplierId: theirSupplier }))).error).toBe(
      "Supplier not found",
    );
    expect(await snapshot()).toBe(before);
    expect((await createMedicine({}, stock())).ok).toBe(true);
    expect((await batchesOf(b)).map((x) => x.quantity)).toEqual([18]);
  });

  it.each([
    ["no expiry date", { expiryDate: "" }, "To add stock, enter the expiry date."],
    ["no batch number", { batchNo: " " }, "To add stock, enter the batch number."],
    ["no quantity", { quantity: "" }, "To add stock, enter a whole quantity above zero."],
    ["no price", { sellPrice: "" }, "To add stock, enter a price such as 12.50."],
    ["a date in the past", { expiryDate: dateIn(-1) }, "This batch has already expired. Check the expiry date."],
  ])("saves nothing with %s", async (_label, changes, error) => {
    await signInAs(a.owner);
    const before = await snapshot();
    expect(await createMedicine({}, stock(changes))).toEqual({ error });
    expect(await snapshot()).toBe(before);
  });

  it("does not let staff reprice stock this way", async () => {
    await signInAs(a.owner);
    await createMedicine({}, stock());
    await signInAs(a.staff);
    expect((await createMedicine({}, stock({ sellPrice: "0.01" }))).error).toContain("Only the owner");
    expect((await batchesOf(a))[0]).toMatchObject({ quantity: 18, sellPrice: 200 });
  });
});

describe("updateMedicine", () => {
  let mine: string;
  let theirs: string;
  beforeEach(async () => {
    mine = await makeMedicine(a, "Dolo 650");
    theirs = await makeMedicine(b, "Their Drug");
    await signInAs(a.owner);
  });

  it("saves changes, including a change of letter case in its own name", async () => {
    const state = await updateMedicine({}, fields({ medicineId: mine, name: "DOLO 650", shelf: "Z9" }));
    expect(state).toEqual({ ok: true, message: "Saved." });
    expect(await medicineById(mine)).toMatchObject({ name: "DOLO 650", shelf: "Z9" });
  });

  it("cannot edit another pharmacy's medicine", async () => {
    const before = await snapshot();
    const state = await updateMedicine({}, fields({ medicineId: theirs, name: "Hacked" }));
    expect(state).toEqual({ error: "Medicine not found" });
    expect(await snapshot()).toBe(before);
  });

  it("rejects a bad id and another medicine's name", async () => {
    await makeMedicine(a, "Crocin");
    const before = await snapshot();
    expect((await updateMedicine({}, fields({ medicineId: "123" }))).error).toContain("Invalid id");
    expect((await updateMedicine({}, fields())).error).toBeTruthy();
    expect((await updateMedicine({}, fields({ medicineId: mine, name: "crocin" }))).error).toBe(
      "Crocin is already in your inventory.",
    );
    expect(await snapshot()).toBe(before);
  });
});

describe("updateBatch", () => {
  let medicine: string;
  let batch: string;
  const typed = (changes: Record<string, string> = {}) =>
    form({
      batchId: batch,
      batchNo: "right1",
      expiryDate: dateIn(300),
      costPrice: "1.50",
      sellPrice: "3",
      ...changes,
    });
  const batchRow = async () => (await db().select().from(batches).where(eq(batches.id, batch)))[0];

  beforeEach(async () => {
    medicine = await makeMedicine(a, "Dolo 650");
    await stockUp(a, line(medicine, "WRONG1", 40, 10));
    batch = await batchId(a, "WRONG1");
    await signInAs(a.owner);
  });

  it("corrects the expiry date, number and prices, and leaves the quantity", async () => {
    expect(await updateBatch({}, typed())).toEqual({ ok: true, message: "Batch RIGHT1 saved." });
    const row = await batchRow();
    expect(row).toMatchObject({ batchNo: "RIGHT1", quantity: 10, costPrice: 150, sellPrice: 300 });
    expect(toDateInput(row.expiryDate)).toBe(dateIn(300));
  });

  it("accepts a date that has passed, and the batch can then no longer be sold", async () => {
    const state = await updateBatch({}, typed({ expiryDate: dateIn(-1) }));
    expect(state.message).toContain("can no longer be sold");
    const sale = await sellAction({ lines: [{ medicineId: medicine, quantity: 1 }] });
    expect(sale).toHaveProperty("error");
    expect((await batchRow()).quantity).toBe(10);
  });

  it("refuses a number that another batch of the medicine has", async () => {
    await stockUp(a, line(medicine, "RIGHT1", 90, 5));
    const before = await snapshot();
    expect((await updateBatch({}, typed())).error).toBe(
      "This medicine already has another batch RIGHT1.",
    );
    expect(await snapshot()).toBe(before);
  });

  it.each([
    ["no expiry date", { expiryDate: "" }, "Enter the expiry date."],
    ["a date that does not exist", { expiryDate: "2030-02-31" }, "That expiry date does not exist."],
    ["no batch number", { batchNo: " " }, "Enter the batch number."],
    ["a bad price", { sellPrice: "-1" }, "Enter a price such as 12.50."],
  ])("refuses %s", async (_label, changes, error) => {
    const before = await snapshot();
    expect(await updateBatch({}, typed(changes))).toEqual({ error });
    expect(await snapshot()).toBe(before);
  });

  it("cannot reach another pharmacy's batch", async () => {
    await signInAs(b.owner);
    const before = await snapshot();
    expect(await updateBatch({}, typed())).toEqual({ error: "Batch not found" });
    expect(await snapshot()).toBe(before);
  });
});

describe("deleteMedicine", () => {
  const remove = (medicineId: string) => deleteMedicine({}, form({ medicineId }));

  it("deletes an unused medicine with its empty batches and alerts", async () => {
    const med = await makeMedicine(a, "Unused");
    const keep = await makeMedicine(a, "Keep");
    await db().insert(batches).values({
      pharmacyId: a.pharmacyId,
      medicineId: med,
      batchNo: "EMPTY",
      expiryDate: new Date("2030-01-01"),
      quantity: 0,
      costPrice: 1,
      sellPrice: 2,
    });
    await db().insert(notifications).values({
      pharmacyId: a.pharmacyId,
      key: `out_of_stock:${med}`,
      type: "low_stock",
      title: "t",
      body: "b",
      medicineId: med,
    });
    await signInAs(a.owner);
    expect(await redirectOf(remove(med))).toBe("/inventory");
    expect((await medicinesOf(a)).map((m) => m.id)).toEqual([keep]);
    expect(await batchesOf(a)).toHaveLength(0);
    expect(await count(notifications, eq(notifications.pharmacyId, a.pharmacyId))).toBe(0);
  });

  const refusal = "This medicine has stock or history, so it cannot be deleted.";

  it("keeps a medicine that has stock", async () => {
    const med = await makeMedicine(a, "Stocked");
    await stockUp(a, line(med, "S1", 100, 5));
    await signInAs(a.owner);
    const before = await snapshot();
    expect(await remove(med)).toEqual({ error: refusal });
    expect(await snapshot()).toBe(before);
  });

  it.each(["sale", "purchase", "adjustment"])("keeps a medicine that only has a %s on record", async (kind) => {
    const med = await makeMedicine(a, "History");
    await stockUp(a, line(med, "H1", 100, 2));
    if (kind === "sale") await createSale(a, { lines: [{ medicineId: med, quantity: 2 }] });
    else
      await adjustStock(a, { batchId: await batchId(a, "H1"), quantity: 2, reason: "damaged" });
    // leave only the kind of history under test
    if (kind !== "purchase")
      await db().delete(purchases).where(eq(purchases.pharmacyId, a.pharmacyId));
    if (kind !== "adjustment")
      await db().delete(adjustments).where(eq(adjustments.pharmacyId, a.pharmacyId));

    await signInAs(a.owner);
    const before = await snapshot();
    expect(await remove(med)).toEqual({ error: refusal });
    expect(await snapshot()).toBe(before);
  });

  it("never leaves stock behind when a delivery arrives during the delete", async () => {
    await signInAs(a.owner);
    for (let round = 0; round < 5; round++) {
      const med = await makeMedicine(a, `Race ${round}`);
      const [delivery] = await Promise.allSettled([
        stockUp(a, line(med, `R${round}`, 100, 5)),
        remove(med),
      ]);
      const stock = await count(batches, eq(batches.medicineId, med));
      // either the delivery got in first and the medicine stays, or the medicine went first
      expect(await count(medicines, eq(medicines.id, med))).toBe(
        delivery.status === "fulfilled" ? 1 : 0,
      );
      expect(stock).toBe(delivery.status === "fulfilled" ? 1 : 0);
    }
  });

  it("cannot delete another pharmacy's medicine, or a bad id", async () => {
    const theirs = await makeMedicine(b, "Their Drug");
    await signInAs(a.owner);
    const before = await snapshot();
    expect(await remove(theirs)).toEqual({ error: "Medicine not found" });
    expect((await remove("nope")).error).toContain("Invalid id");
    expect(await snapshot()).toBe(before);
  });
});

describe("adjustBatch", () => {
  let batch: string;
  let theirBatch: string;
  beforeEach(async () => {
    const med = await makeMedicine(a, "Adjust");
    const theirs = await makeMedicine(b, "Adjust");
    await stockUp(a, line(med, "A1", 100, 10));
    await stockUp(b, line(theirs, "B1", 100, 10));
    batch = await batchId(a, "A1");
    theirBatch = await batchId(b, "B1");
    await signInAs(a.owner);
  });

  const adjust = (changes: Record<string, string | number> = {}) =>
    adjustBatch({}, form({ batchId: batch, quantity: 3, reason: "damaged", note: "", ...changes }));

  it("removes units and records who did it", async () => {
    expect(await adjust({ note: "  dropped  " })).toEqual({ ok: true, message: "Stock updated." });
    expect(await quantities(a)).toEqual({ A1: 7 });
    const [record] = await adjustmentsOf(a);
    expect(record).toMatchObject({
      quantity: 3,
      value: 300,
      note: "dropped",
      createdByName: a.owner.name,
    });
    expect(record.createdBy).toBe(a.owner.id);
  });

  it.each([
    ["no reason", { reason: "" }, /Choose a reason/],
    ["unknown reason", { reason: "stolen" }, /^Check the reason\./],
    ["zero quantity", { quantity: 0 }, /^Check the quantity\./],
    ["negative quantity", { quantity: -4 }, /^Check the quantity\./],
    ["fractional quantity", { quantity: 1.5 }, /^Check the quantity\./],
    ["more than in stock", { quantity: 11 }, /Only 10 units/],
    ["bad batch id", { batchId: "1" }, /^Check the batch id\./],
  ])("rejects %s", async (_label, changes, message) => {
    const before = await snapshot();
    expect((await adjust(changes)).error).toMatch(message);
    expect(await snapshot()).toBe(before);
  });

  it("cannot adjust another pharmacy's batch", async () => {
    const before = await snapshot();
    expect(await adjust({ batchId: theirBatch })).toEqual({ error: "Batch not found" });
    expect(await snapshot()).toBe(before);
  });
});

describe("receive (stock-in)", () => {
  let med: string;
  let theirMed: string;
  let supplier: string;
  let theirSupplier: string;
  beforeEach(async () => {
    med = await makeMedicine(a, "Stock In");
    theirMed = await makeMedicine(b, "Stock In");
    supplier = await makeSupplier(a, "Mine");
    theirSupplier = await makeSupplier(b, "Theirs");
    await signInAs(a.staff);
  });

  const item = (changes: Partial<PurchaseForm["lines"][number]> = {}) => ({
    medicineId: med,
    batchNo: "r1",
    expiryDate: dateIn(200),
    quantity: "10",
    costPrice: "12.50",
    sellPrice: "15",
    ...changes,
  });
  const send = (changes: Partial<PurchaseForm> = {}) =>
    receive({ supplierId: supplier, invoiceNo: " INV-7 ", lines: [item()], ...changes });

  it("lets staff receive stock and converts prices to minor units", async () => {
    expect(await send()).toEqual({ ok: true, message: "Stock received: 1 line added." });
    const [batch] = await batchesOf(a);
    expect(batch).toMatchObject({ batchNo: "R1", quantity: 10, costPrice: 1250, sellPrice: 1500 });
    const [purchase] = await purchasesOf(a);
    expect(purchase).toMatchObject({
      invoiceNo: "INV-7",
      totalCost: 12500,
      supplierName: "Mine",
      createdByName: a.staff.name,
    });
    expect(
      await send({ supplierId: "", lines: [item(), item({ batchNo: "r2", expiryDate: dateIn(0) })] }),
    ).toEqual({ ok: true, message: "Stock received: 2 lines added." });
  });

  it.each([
    ["no medicine", { medicineId: "" }, "Line 2: choose a medicine."],
    ["no batch number", { batchNo: "  " }, "Line 2: enter the batch number."],
    ["no expiry", { expiryDate: "" }, "Line 2: enter the expiry date."],
    ["zero quantity", { quantity: "0" }, "Line 2: enter a whole quantity above zero."],
    ["decimal quantity", { quantity: "1.5" }, "Line 2: enter a whole quantity above zero."],
    ["negative price", { costPrice: "-1" }, "Line 2: enter a price such as 12.50."],
    ["three decimals", { sellPrice: "1.234" }, "Line 2: enter a price such as 12.50."],
    ["bad medicine id", { medicineId: "abc" }, "Line 2: Invalid id."],
  ])("points at the line with %s", async (_label, changes, error) => {
    const before = await snapshot();
    expect(await send({ lines: [item(), item({ batchNo: "r2", ...changes })] })).toEqual({ error });
    expect(await snapshot()).toBe(before);
  });

  it("rejects expired stock, an empty invoice, too many lines and a long invoice number", async () => {
    const before = await snapshot();
    expect((await send({ lines: [item({ expiryDate: dateIn(-1) })] })).error).toBe(
      "Line 1: this batch has already expired.",
    );
    expect((await send({ lines: [item({ expiryDate: "2030-13-45" })] })).error).toBeTruthy();
    expect((await send({ lines: [] })).error).toBe("Add at least one item");
    expect((await send({ lines: Array.from({ length: 101 }, () => item()) })).error).toBeTruthy();
    expect((await send({ invoiceNo: "x".repeat(61) })).error).toBeTruthy();
    expect((await receive(null as unknown as PurchaseForm)).error).toBeTruthy();
    expect(await snapshot()).toBe(before);
  });

  it("rejects a date that does not exist", async () => {
    const year = new Date().getFullYear() + 2;
    const state = await send({ lines: [item({ expiryDate: `${year}-02-30` })] });
    expect(state.error).toBeTruthy();
  });

  it("cannot use another pharmacy's medicine or supplier", async () => {
    const before = await snapshot();
    expect(await send({ lines: [item(), item({ medicineId: theirMed })] })).toEqual({
      error: "Medicine not found",
    });
    expect(await send({ supplierId: theirSupplier })).toEqual({ error: "Supplier not found" });
    expect(await snapshot()).toBe(before);
  });
});

describe("sellAction", () => {
  let med: string;
  let theirMed: string;
  beforeEach(async () => {
    med = await makeMedicine(a, "Counter");
    theirMed = await makeMedicine(b, "Counter");
    await stockUp(a, line(med, "A1", 100, 5));
    await stockUp(b, line(theirMed, "B1", 100, 5));
    await signInAs(a.staff);
  });

  it("lets staff sell, with prices and seller taken from the server", async () => {
    const forged = {
      customerName: " Ravi ",
      pharmacyId: b.pharmacyId,
      totalAmount: 1,
      lines: [{ medicineId: med, quantity: 2, sellPrice: 1, batchId: "x" }],
    };
    const result = await sellAction(forged);
    expect(result).toMatchObject({ ok: true, billNo: 1, totalAmount: 300 });
    const [sale] = await salesOf(a);
    expect(sale.id).toBe(result.ok && result.saleId);
    expect(sale).toMatchObject({ customerName: "Ravi", createdByName: a.staff.name });
    expect(await quantities(a)).toEqual({ A1: 3 });
    expect(await salesOf(b)).toHaveLength(0);
    expect(revalidated).toContainEqual(["/sales"]);
  });

  it.each([
    ["an empty cart", [], /Add at least one item/],
    ["zero quantity", [{ quantity: 0 }], /quantity/],
    ["more than in stock", [{ quantity: 6 }], /5 available/],
  ])("rejects %s", async (_label, lines, message) => {
    const result = await sellAction({ lines: lines.map((l) => ({ medicineId: med, ...l })) });
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(message) });
    expect(await quantities(a)).toEqual({ A1: 5 });
    expect(await count(sales, eq(sales.pharmacyId, a.pharmacyId))).toBe(0);
  });

  it("cannot sell another pharmacy's medicine", async () => {
    const result = await sellAction({
      lines: [
        { medicineId: med, quantity: 1 },
        { medicineId: theirMed, quantity: 1 },
      ],
    });
    expect(result).toEqual({ ok: false, error: "Medicine not found" });
    expect(await quantities(a)).toEqual({ A1: 5 });
    expect(await quantities(b)).toEqual({ B1: 5 });
  });
});
