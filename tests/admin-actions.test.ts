/* Supplier, team and settings server actions (owner only; see access.test.ts for roles). */
import "./next-runtime";
import bcrypt from "bcryptjs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { updateSettings } from "@/app/(app)/settings/actions";
import { saveSupplier } from "@/app/(app)/suppliers/actions";
import { addMember, resetMemberPassword, setMemberActive } from "@/app/(app)/team/actions";
import { and, eq } from "drizzle-orm";
import { suppliers, users } from "@/db/schema";
import { db } from "@/lib/db";
import {
  currentUserFor,
  form,
  makeTenant,
  makeUser,
  signInAs,
  snapshot,
  uniqueEmail,
  restoreToken,
  type Tenant,
} from "./app-helpers";
import {
  count,
  makeSupplier,
  pharmacyById,
  setupDb,
  teardownDb,
  userByEmail,
  userById,
} from "./helpers";

let a: Tenant;
let b: Tenant;

const supplierCount = (t: Tenant) => count(suppliers, eq(suppliers.pharmacyId, t.pharmacyId));
const supplierById = async (id: string) =>
  (await db().select().from(suppliers).where(eq(suppliers.id, id)))[0];

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(async () => {
  a = await makeTenant("A");
  b = await makeTenant("B");
  await signInAs(a.owner);
});

describe("saveSupplier", () => {
  const fields = (changes: Record<string, string | number> = {}) =>
    form({
      name: "Apex",
      contactPerson: "Ravi",
      phone: "98300 00000",
      email: "orders@example.test",
      leadTimeDays: 4,
      returnWindowDays: 45,
      ...changes,
    });

  it("creates and then updates a supplier in the owner's own pharmacy", async () => {
    expect(await saveSupplier({}, fields({ pharmacyId: b.pharmacyId }))).toEqual({
      ok: true,
      message: "Apex added.",
    });
    const [created] = await db().select().from(suppliers).where(eq(suppliers.pharmacyId, a.pharmacyId));
    expect(created).toMatchObject({ name: "Apex", leadTimeDays: 4, returnWindowDays: 45 });
    expect(await supplierCount(b)).toBe(0);

    const supplierId = created.id;
    expect(await saveSupplier({}, fields({ supplierId, name: "APEX", email: "" }))).toEqual({
      ok: true,
      message: "Saved.",
    });
    expect(await supplierById(supplierId)).toMatchObject({ name: "APEX", email: "" });
    expect(await supplierCount(a)).toBe(1);
  });

  it.each([
    ["short name", { name: "A" }, /Enter the supplier name/],
    ["bad email", { email: "nope" }, /email/],
    ["negative lead time", { leadTimeDays: -1 }, /^Check the lead time days\./],
    ["fractional return window", { returnWindowDays: 1.5 }, /whole number of days/],
    ["too long return window", { returnWindowDays: 366 }, /^Check the return window days\./],
    ["bad supplier id", { supplierId: "xyz" }, /Invalid id/],
    ["empty supplier id", { supplierId: "" }, /Invalid id/],
  ])("rejects a %s", async (_label, changes, message) => {
    const before = await snapshot();
    expect((await saveSupplier({}, fields(changes))).error).toMatch(message);
    expect(await snapshot()).toBe(before);
  });

  it("keeps names unique per pharmacy, ignoring case", async () => {
    await saveSupplier({}, fields());
    expect(await saveSupplier({}, fields({ name: "apex" }))).toEqual({
      error: "Apex is already in your suppliers.",
    });
    await signInAs(b.owner);
    expect((await saveSupplier({}, fields())).ok).toBe(true);
  });

  it("cannot update another pharmacy's supplier", async () => {
    const theirs = await makeSupplier(b, "Theirs");
    const before = await snapshot();
    expect(await saveSupplier({}, fields({ supplierId: theirs }))).toEqual({
      error: "Supplier not found",
    });
    expect(await snapshot()).toBe(before);
  });

  it("keeps names unique when they are added at the same moment", async () => {
    await Promise.all(
      ["Race Co", "RACE CO", "race co", "Race co", "race Co", "RACE co"].map((name) =>
        saveSupplier({}, fields({ name })),
      ),
    );
    expect(await supplierCount(a)).toBe(1);
  });
});

describe("addMember", () => {
  const add = (changes: Record<string, string> = {}) =>
    addMember(
      {},
      form({ name: "Priya", email: uniqueEmail("Priya"), role: "staff", ...changes }),
    );

  it.each(["staff", "owner"])("adds a %s with a working temporary password", async (role) => {
    const email = uniqueEmail("Member");
    const state = await add({ email, role, pharmacyId: b.pharmacyId });
    expect(state.message).toMatch(/^Priya added\. Temporary password: [\w-]{12} \(shown only once\)\.$/);
    const password = /password: (\S+) /.exec(state.message!)![1];
    const user = await userByEmail(email.toLowerCase());
    expect(user).toMatchObject({ role, active: true });
    expect(user.pharmacyId).toBe(a.pharmacyId);
    expect(await bcrypt.compare(password, user.passwordHash)).toBe(true);
  });

  it.each([
    ["short name", { name: "P" }, /Enter the person's name/],
    ["bad email", { email: "priya" }, /Enter a valid email/],
    ["unknown role", { role: "admin" }, /^Check the role/],
  ])("rejects a %s", async (_label, changes, message) => {
    const before = await snapshot();
    expect((await add(changes)).error).toMatch(message);
    expect(await snapshot()).toBe(before);
  });

  it("refuses an email used by any pharmacy", async () => {
    const before = await snapshot();
    expect(await add({ email: b.staff.email.toUpperCase() })).toEqual({
      error: "This email is already registered.",
    });
    expect(await snapshot()).toBe(before);
  });
});

describe("setMemberActive", () => {
  const set = (userId: string, active: boolean) =>
    setMemberActive({}, form({ userId, active: String(active) }));

  it("disables and re-enables a member", async () => {
    expect(await set(a.staff.id, false)).toEqual({ ok: true });
    expect((await userById(a.staff.id)).active).toBe(false);
    expect(await set(a.staff.id, true)).toEqual({ ok: true });
    expect((await userById(a.staff.id)).active).toBe(true);
  });

  it("can disable a second owner", async () => {
    const second = await makeUser(a.pharmacyId, "owner", "Second");
    expect(await set(second.id, false)).toEqual({ ok: true });
  });

  it("cannot disable yourself", async () => {
    expect(await set(a.owner.id, false)).toEqual({ error: "You cannot disable your own account." });
    expect((await userById(a.owner.id)).active).toBe(true);
  });

  it("cannot disable yourself with your id in capitals", async () => {
    await makeUser(a.pharmacyId, "owner", "Second");
    await set(a.owner.id.toUpperCase(), false);
    expect((await userById(a.owner.id)).active).toBe(true);
  });

  it("never leaves a pharmacy without an active owner, even when two disable each other", async () => {
    const second = await makeUser(a.pharmacyId, "owner", "Second");
    const firstToken = await signInAs(a.owner);
    const secondToken = await signInAs(second);
    for (let round = 0; round < 5; round++) {
      const owners = and(eq(users.pharmacyId, a.pharmacyId), eq(users.role, "owner"));
      await db().update(users).set({ active: true }).where(owners);
      restoreToken(firstToken);
      const one = set(second.id, false);
      // let the first request read its cookie before the "other browser" takes over
      await new Promise((r) => setImmediate(r));
      restoreToken(secondToken);
      const two = set(a.owner.id, false);
      await Promise.allSettled([one, two]);
      expect(await count(users, and(owners, eq(users.active, true)))).toBeGreaterThan(0);
    }
  });

  it("cannot touch another pharmacy's people, or a bad id", async () => {
    const before = await snapshot();
    expect(await set(b.staff.id, false)).toEqual({ error: "Team member not found." });
    expect(await set(b.owner.id, false)).toEqual({ error: "Team member not found." });
    expect((await set("1", false)).error).toContain("Invalid id");
    expect(await snapshot()).toBe(before);
  });
});

describe("resetMemberPassword", () => {
  const reset = (userId: string) => resetMemberPassword({}, form({ userId }));

  it("refuses your own account and sends you to the account page", async () => {
    const before = await snapshot();
    expect(await reset(a.owner.id)).toEqual({
      error: "Change your own password from your account page.",
    });
    expect(await snapshot()).toBe(before);
  });

  it("refuses your own id written in capitals", async () => {
    const before = await snapshot();
    await reset(a.owner.id.toUpperCase());
    expect(await snapshot()).toBe(before);
  });

  it("cannot reset another pharmacy's passwords", async () => {
    const theirToken = await signInAs(b.staff);
    await signInAs(a.owner);
    const before = await snapshot();
    expect(await reset(b.staff.id)).toEqual({ error: "Team member not found." });
    expect((await reset("1")).error).toContain("Invalid id");
    expect(await snapshot()).toBe(before);
    expect((await currentUserFor(theirToken))?.userId).toBe(b.staff.id);
  });

  it("is turned off in the demo, as is adding people", async () => {
    const demo = await makeTenant("Demo", { isDemo: true });
    await signInAs(demo.owner);
    const before = await snapshot();
    expect((await reset(demo.staff.id)).error).toBe("Password reset is turned off in the demo.");
    expect(
      (await addMember({}, form({ name: "Real", email: uniqueEmail(), role: "staff" }))).error,
    ).toBe("Adding people is turned off in the demo.");
    expect(await snapshot()).toBe(before);
  });
});

describe("updateSettings", () => {
  const fields = (changes: Record<string, string | number> = {}) =>
    form({
      name: "Renamed Pharmacy",
      phone: " 12345 ",
      address: "1 Main Road",
      currency: "USD",
      timezone: "Europe/London",
      expiryAlertDays: 45,
      coverDays: 21,
      ...changes,
    });

  it("saves to the owner's own pharmacy only, ignoring protected fields", async () => {
    const other = await pharmacyById(b.pharmacyId);
    const state = await updateSettings(
      {},
      fields({ id: b.pharmacyId, pharmacyId: b.pharmacyId, isDemo: "true", billSeq: 999 }),
    );
    expect(state).toEqual({ ok: true, message: "Settings saved." });
    expect(await pharmacyById(a.pharmacyId)).toMatchObject({
      name: "Renamed Pharmacy",
      phone: "12345",
      currency: "USD",
      timezone: "Europe/London",
      expiryAlertDays: 45,
      coverDays: 21,
      isDemo: false,
      billSeq: 0,
    });
    expect(await pharmacyById(b.pharmacyId)).toEqual(other);
  });

  it.each([
    ["name", "x"],
    ["phone", "1".repeat(31)],
    ["address", "a".repeat(301)],
    ["currency", "ABC"],
    ["timezone", "Nowhere/City"],
    ["timezone", ""],
    ["expiryAlertDays", 0],
    ["expiryAlertDays", 366],
    ["coverDays", 0],
    ["coverDays", 181],
    ["coverDays", 1.5],
  ])("rejects a bad %s (%s)", async (field, value) => {
    const before = await snapshot();
    expect((await updateSettings({}, fields({ [field]: value }))).error).toContain(field.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase());
    expect(await snapshot()).toBe(before);
  });
});

describe("limits against abuse", () => {
  const add = () =>
    addMember({}, form({ name: "Extra", email: uniqueEmail("extra"), role: "staff" }));

  it("stops adding people after ten in a day", async () => {
    const owner = await makeTenant("Busy");
    await signInAs(owner.owner);
    for (let i = 0; i < 10; i++) expect((await add()).ok).toBe(true);
    expect((await add()).error).toContain("Too many team changes");
  });
});
