/*
 * Builds a throw-away pharmacy with realistic sample data.
 * Demo users get a random password, so nobody can log in to them later.
 */
import { randomBytes, randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { and, eq, lt } from "drizzle-orm";
import {
  batches as batchRows,
  medicines as medicineRows,
  pharmacies,
  saleLines,
  sales,
  suppliers as supplierRows,
  users,
  type Role,
} from "@/db/schema";
import { db, inTransaction } from "@/lib/db";
import { addDays, todayIn } from "@/lib/format";
import { syncAlerts } from "@/services/alerts";

const SUPPLIERS = [
  { name: "Apex Distributors", contactPerson: "Ravi Sen", phone: "98300 00001", leadTimeDays: 3, returnWindowDays: 60 },
  { name: "HealWell Agencies", contactPerson: "Meena Das", phone: "98300 00002", leadTimeDays: 5, returnWindowDays: 30 },
];

/** [name, generic, form, unit, shelf, reorderLevel, unitsSoldPerDay, cost, price, batches: [qty, expiresInDays, supplier]] */
type Row = [string, string, string, string, string, number, number, number, number, [number, number, 0 | 1][]];

const MEDICINES: Row[] = [
  ["Paracetamol 650", "Paracetamol", "Tablet", "tablet", "A1", 100, 24, 120, 200, [[180, 45, 0], [600, 420, 0]]],
  ["Amoxicillin 500", "Amoxicillin", "Capsule", "capsule", "A2", 60, 6, 450, 700, [[960, 110, 0]]],
  ["Cetirizine 10", "Cetirizine", "Tablet", "tablet", "A3", 50, 9, 80, 180, [[40, 300, 1]]],
  ["Pantoprazole 40", "Pantoprazole", "Tablet", "tablet", "B1", 80, 12, 320, 550, [[30, 20, 1], [300, 260, 1]]],
  ["Metformin 500", "Metformin", "Tablet", "tablet", "B2", 120, 15, 110, 190, [[900, 500, 0]]],
  ["Azithromycin 500", "Azithromycin", "Tablet", "tablet", "B3", 30, 1, 1450, 2100, [[200, 130, 0]]],
  ["ORS Sachet", "Oral rehydration salts", "Sachet", "sachet", "C1", 40, 5, 900, 1500, [[25, -6, 1], [90, 200, 1]]],
  ["Cough Syrup 100ml", "Dextromethorphan", "Syrup", "bottle", "C2", 12, 0.6, 6500, 9500, [[60, 75, 1]]],
  ["Insulin Glargine", "Insulin glargine", "Injection", "pen", "Fridge", 6, 0.4, 42000, 52000, [[20, 40, 0]]],
  ["Vitamin D3 60K", "Cholecalciferol", "Capsule", "capsule", "C3", 20, 0, 1800, 3000, [[80, 160, 1]]],
];

const HISTORY_DAYS = 30;

/** Demo workspaces are disposable: remove the ones older than a day. */
async function removeOldDemos() {
  // deleting a pharmacy takes everything it owns with it
  await db()
    .delete(pharmacies)
    .where(and(eq(pharmacies.isDemo, true), lt(pharmacies.createdAt, addDays(new Date(), -1))));
}

export async function createDemoWorkspace(role: Role = "owner"): Promise<string> {
  await removeOldDemos();
  const now = new Date();
  const start = addDays(now, -HISTORY_DAYS);
  const passwordHash = await bcrypt.hash(randomBytes(24).toString("hex"), 10);
  const tag = randomBytes(6).toString("hex");

  // all or nothing, so a failure cannot leave half a sample pharmacy behind
  const { pharmacyId, userId } = await inTransaction(async (tx) => {
    const [pharmacy] = await tx
      .insert(pharmacies)
      .values({ name: "City Care Pharmacy (demo)", isDemo: true })
      .returning();
    const pharmacyId = pharmacy.id;
    const today = todayIn(pharmacy.timezone);

    const [owner, staff] = await tx
      .insert(users)
      .values([
        { pharmacyId, name: "Demo Owner", email: `owner-${tag}@demo.meditrack.test`, passwordHash, role: "owner" },
        { pharmacyId, name: "Demo Staff", email: `staff-${tag}@demo.meditrack.test`, passwordHash, role: "staff" },
      ])
      .returning();

    const suppliers = await tx
      .insert(supplierRows)
      .values(SUPPLIERS.map((s) => ({ ...s, pharmacyId })))
      .returning();

    const medicines: (typeof medicineRows.$inferInsert & { id: string })[] = [];
    const batches: (typeof batchRows.$inferInsert & { id: string })[] = [];
    const perDay: { medicine: number; rate: number; batch: number }[] = [];
    for (const [i, row] of MEDICINES.entries()) {
      const [name, genericName, form, unit, shelf, reorderLevel, rate, cost, price, lots] = row;
      const medicine = { id: randomUUID(), pharmacyId, name, genericName, form, unit, shelf, reorderLevel, createdAt: start };
      medicines.push(medicine);
      lots.forEach(([quantity, inDays, supplier], n) => {
        batches.push({
          id: randomUUID(),
          pharmacyId,
          medicineId: medicine.id,
          supplierId: suppliers[supplier].id,
          batchNo: `${name.slice(0, 3).toUpperCase()}${i + 1}0${n + 1}`,
          expiryDate: addDays(today, inDays),
          quantity,
          costPrice: cost,
          sellPrice: price,
        });
      });
      // history is recorded against the longest-dated batch
      if (rate > 0) perDay.push({ medicine: i, rate, batch: batches.length - 1 });
    }
    await tx.insert(medicineRows).values(medicines);
    await tx.insert(batchRows).values(batches);

    const bills: (typeof sales.$inferInsert)[] = [];
    const billLines: (typeof saleLines.$inferInsert)[] = [];
    let billNo = 0;
    for (let day = HISTORY_DAYS - 1; day >= 0; day--) {
      const saleId = randomUUID();
      const lines: (typeof saleLines.$inferInsert)[] = [];
      for (const { medicine, rate, batch } of perDay) {
        // deterministic wobble; rates below 1 sell every few days
        const d = HISTORY_DAYS - day;
        const wobble = rate >= 1 ? 1 + (((d * 7 + medicine * 3) % 5) - 2) / 10 : 1;
        const quantity = Math.floor(d * rate * wobble) - Math.floor((d - 1) * rate * wobble);
        if (quantity <= 0) continue;
        const b = batches[batch];
        lines.push({
          saleId,
          pharmacyId,
          lineNo: lines.length + 1,
          medicineId: b.medicineId,
          batchId: b.id,
          medicineName: medicines[medicine].name,
          batchNo: b.batchNo,
          expiryDate: b.expiryDate,
          quantity,
          costPrice: b.costPrice,
          sellPrice: b.sellPrice,
        });
      }
      if (!lines.length) continue;
      bills.push({
        id: saleId,
        pharmacyId,
        billNo: ++billNo,
        totalAmount: lines.reduce((n, l) => n + l.quantity * l.sellPrice, 0),
        totalCost: lines.reduce((n, l) => n + l.quantity * l.costPrice, 0),
        createdBy: staff.id,
        createdByName: staff.name,
        createdAt: addDays(now, -day),
      });
      billLines.push(...lines);
    }
    await tx.insert(sales).values(bills);
    await tx.insert(saleLines).values(billLines);
    await tx.update(pharmacies).set({ billSeq: billNo }).where(eq(pharmacies.id, pharmacyId));

    return { pharmacyId, userId: role === "staff" ? staff.id : owner.id };
  });

  await syncAlerts(pharmacyId);
  return userId;
}
