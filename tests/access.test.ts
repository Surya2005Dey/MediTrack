/* Who may call which server action. A refused call must change nothing. */
import "./next-runtime";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { changeOwnPassword } from "@/app/(app)/account/actions";
import { checkNow, markAllRead, markRead } from "@/app/(app)/alerts/actions";
import {
  adjustBatch,
  createMedicine,
  deleteMedicine,
  updateBatch,
  updateMedicine,
} from "@/app/(app)/inventory/actions";
import { receive } from "@/app/(app)/purchases/actions";
import { sellAction } from "@/app/(app)/sales/actions";
import { updateSettings } from "@/app/(app)/settings/actions";
import { saveSupplier } from "@/app/(app)/suppliers/actions";
import { addMember, resetMemberPassword, setMemberActive } from "@/app/(app)/team/actions";
import { eq } from "drizzle-orm";
import { notifications, users } from "@/db/schema";
import { db } from "@/lib/db";
import {
  form,
  makeTenant,
  makeUser,
  PASSWORD,
  redirectOf,
  signInAs,
  signOut,
  snapshot,
  uniqueEmail,
  type Tenant,
} from "./app-helpers";
import {
  batchId,
  dateIn,
  line,
  makeMedicine,
  makeSupplier,
  setupDb,
  stockUp,
  teardownDb,
} from "./helpers";

let tenant: Tenant;
let med: string;
let empty: string;
let supplier: string;
let batch: string;
let notification: string;
let otherOwner: string;

beforeAll(async () => {
  await setupDb();
  tenant = await makeTenant("Access");
  med = await makeMedicine(tenant, "Paracetamol", 50);
  empty = await makeMedicine(tenant, "Never stocked");
  supplier = await makeSupplier(tenant, "Supplier One");
  await stockUp(tenant, line(med, "P1", 100, 10));
  batch = await batchId(tenant, "P1");
  const [alert] = await db()
    .insert(notifications)
    .values({ pharmacyId: tenant.pharmacyId, key: "k", type: "low_stock", title: "t", body: "b" })
    .returning();
  notification = alert.id;
  otherOwner = (await makeUser(tenant.pharmacyId, "owner", "Second Owner")).id;
});
afterAll(teardownDb);

const medicineFields = {
  genericName: "",
  form: "Tablet",
  unit: "tablet",
  shelf: "",
  reorderLevel: 1,
};
const settingsFields = {
  name: "Renamed",
  phone: "",
  address: "",
  currency: "USD",
  timezone: "Europe/London",
  expiryAlertDays: 10,
  coverDays: 10,
};
const supplierFields = {
  contactPerson: "",
  phone: "",
  email: "",
  leadTimeDays: 1,
  returnWindowDays: 1,
};

// every call below is valid, so only the permission check can stop it
const ownerOnly: [string, () => Promise<unknown>][] = [
  [
    "updateMedicine",
    () => updateMedicine({}, form({ ...medicineFields, medicineId: med, name: "Hacked" })),
  ],
  ["deleteMedicine", () => deleteMedicine({}, form({ medicineId: empty }))],
  ["adjustBatch", () => adjustBatch({}, form({ batchId: batch, quantity: 1, reason: "damaged" }))],
  [
    "updateBatch",
    () =>
      updateBatch(
        {},
        form({ batchId: batch, batchNo: "X", expiryDate: dateIn(99), costPrice: 1, sellPrice: 1 }),
      ),
  ],
  ["updateSettings", () => updateSettings({}, form(settingsFields))],
  ["saveSupplier (new)", () => saveSupplier({}, form({ ...supplierFields, name: "Sneaky" }))],
  [
    "saveSupplier (edit)",
    () => saveSupplier({}, form({ ...supplierFields, name: "Sneaky", supplierId: supplier })),
  ],
  [
    "addMember",
    () => addMember({}, form({ name: "Friend", email: uniqueEmail("friend"), role: "owner" })),
  ],
  ["setMemberActive", () => setMemberActive({}, form({ userId: otherOwner, active: "false" }))],
  ["resetMemberPassword", () => resetMemberPassword({}, form({ userId: otherOwner }))],
];

const anySignedIn: [string, () => Promise<unknown>][] = [
  ["createMedicine", () => createMedicine({}, form({ ...medicineFields, name: "Anon" }))],
  [
    "receive",
    () =>
      receive({
        supplierId: "",
        invoiceNo: "",
        lines: [
          {
            medicineId: med,
            batchNo: "Z1",
            expiryDate: dateIn(50),
            quantity: "1",
            costPrice: "1",
            sellPrice: "2",
          },
        ],
      }),
  ],
  ["sellAction", () => sellAction({ lines: [{ medicineId: med, quantity: 1 }] })],
  ["checkNow", () => checkNow()],
  ["markRead", () => markRead(form({ id: notification }))],
  ["markAllRead", () => markAllRead()],
  [
    "changeOwnPassword",
    () => changeOwnPassword({}, form({ current: PASSWORD, next: "another-password" })),
  ],
];

describe("staff cannot use owner-only actions", () => {
  it.each(ownerOnly)("%s", async (_name, call) => {
    await signInAs(tenant.staff);
    const before = await snapshot();
    expect(await redirectOf(call())).toBe("/dashboard");
    expect(await snapshot()).toBe(before);
  });
});

describe("signed-out visitors are sent to the sign-in page", () => {
  it.each([...ownerOnly, ...anySignedIn])("%s", async (_name, call) => {
    signOut();
    const before = await snapshot();
    expect(await redirectOf(call())).toBe("/login");
    expect(await snapshot()).toBe(before);
  });
});

describe("disabled accounts are sent to the sign-in page", () => {
  it.each([...ownerOnly, ...anySignedIn])("%s", async (_name, call) => {
    const gone = await makeUser(tenant.pharmacyId, "owner", "Gone");
    await signInAs(gone);
    await db().update(users).set({ active: false }).where(eq(users.id, gone.id));
    const before = await snapshot();
    expect(await redirectOf(call())).toBe("/login");
    expect(await snapshot()).toBe(before);
  });
});
