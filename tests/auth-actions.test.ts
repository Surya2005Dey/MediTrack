import { cookieJar } from "./next-runtime";
import bcrypt from "bcryptjs";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { login, logout, register, startDemo } from "@/app/(auth)/actions";
import { getCurrentUser } from "@/lib/auth";
import { Pharmacy, User } from "@/models";
import {
  COOKIE,
  form,
  makeTenant,
  makeUser,
  PASSWORD,
  redirectOf,
  signOut,
  uniqueEmail,
  type Tenant,
} from "./app-helpers";
import { setupDb, teardownDb } from "./helpers";

let tenant: Tenant;

beforeAll(async () => {
  await setupDb();
  tenant = await makeTenant("Auth");
});
afterAll(teardownDb);
beforeEach(signOut);
afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.ENABLE_DEMO;
});

const signUp = (changes: Record<string, string> = {}) =>
  form({
    pharmacyName: "New Pharmacy",
    name: "New Owner",
    email: uniqueEmail("new"),
    password: "a-long-password",
    currency: "INR",
    timezone: "Asia/Kolkata",
    ...changes,
  });

const attempt = (email: string, password: string) => login({}, form({ email, password }));

describe("register", () => {
  it("creates a pharmacy with an owner, signs them in and redirects", async () => {
    const email = uniqueEmail("Mixed.Case");
    const url = await redirectOf(
      register({}, signUp({ email, pharmacyName: "  Corner Chemist  ", currency: "BDT" })),
    );
    expect(url).toBe("/dashboard");

    const user = await User.findOne({ email: email.toLowerCase() }).lean();
    expect(user).toMatchObject({ role: "owner", active: true, sessionVersion: 0 });
    expect(user!.passwordHash).not.toContain("a-long-password");
    expect(await bcrypt.compare("a-long-password", user!.passwordHash)).toBe(true);
    const pharmacy = await Pharmacy.findById(user!.pharmacyId).lean();
    expect(pharmacy).toMatchObject({ name: "Corner Chemist", currency: "BDT", isDemo: false });

    expect((await getCurrentUser())?.userId).toBe(String(user!._id));
    expect(cookieJar.get(COOKIE)?.options).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 7 * 24 * 60 * 60,
    });
  });

  it("falls back to Asia/Kolkata for an unknown timezone", async () => {
    const email = uniqueEmail("tz");
    await redirectOf(register({}, signUp({ email, timezone: "Mars/Olympus" })));
    const user = await User.findOne({ email }).lean();
    expect((await Pharmacy.findById(user!.pharmacyId).lean())?.timezone).toBe("Asia/Kolkata");
  });

  it("ignores role, pharmacyId and isDemo smuggled into the form", async () => {
    const email = uniqueEmail("smuggle");
    await redirectOf(
      register({}, signUp({ email, role: "staff", pharmacyId: tenant.pharmacyId, isDemo: "true" })),
    );
    const user = await User.findOne({ email }).lean();
    expect(user!.role).toBe("owner");
    expect(String(user!.pharmacyId)).not.toBe(tenant.pharmacyId);
    expect((await Pharmacy.findById(user!.pharmacyId).lean())?.isDemo).toBe(false);
  });

  it.each([
    ["short pharmacy name", { pharmacyName: "A" }, /^pharmacyName:/],
    ["blank owner name", { name: "   " }, /^name:/],
    ["bad email", { email: "not-an-email" }, /^email:/],
    ["short password", { password: "1234567" }, /at least 8 characters/],
    ["over-long password", { password: "x".repeat(73) }, /^password:/],
    ["unknown currency", { currency: "XXX" }, /^currency:/],
  ])("rejects a %s without writing anything", async (_label, changes, message) => {
    const before = [await Pharmacy.countDocuments(), await User.countDocuments()];
    const state = await register({}, signUp(changes));
    expect(state.error).toMatch(message);
    expect([await Pharmacy.countDocuments(), await User.countDocuments()]).toEqual(before);
    expect(cookieJar.size).toBe(0);
  });

  it("refuses an email that is already used, in any letter case", async () => {
    const pharmacies = await Pharmacy.countDocuments();
    const state = await register({}, signUp({ email: tenant.owner.email.toUpperCase() }));
    expect(state).toEqual({ error: "This email is already registered." });
    expect(await Pharmacy.countDocuments()).toBe(pharmacies);
    expect(cookieJar.size).toBe(0);
  });

  it("leaves no orphan pharmacy when two sign-ups use one email at once", async () => {
    const email = uniqueEmail("race");
    const pharmacies = await Pharmacy.countDocuments();
    const results = await Promise.allSettled(
      Array.from({ length: 4 }, () => register({}, signUp({ email }))),
    );
    // the winner redirects (a rejection here), the others get an error state
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
    expect(await User.countDocuments({ email })).toBe(1);
    expect(await Pharmacy.countDocuments()).toBe(pharmacies + 1);
  });

  it("does not ignore the end of a long non-Latin password", async () => {
    const email = uniqueEmail("bytes");
    const start = "পাসওয়ার্ড".repeat(4); // 40 characters, 120 bytes
    const state = await register({}, signUp({ email, password: `${start}-right` })).catch(() => null);
    // either the password is refused as too long, or all of it must count
    if (state?.error) return;
    signOut();
    const second = await attempt(email, `${start}-WRONG`).catch(() => null);
    expect(second?.error).toBe("Wrong email or password.");
  });
});

describe("login", () => {
  it("signs in with the right password, tolerating spaces and capitals in the email", async () => {
    const url = await redirectOf(attempt(`  ${tenant.staff.email.toUpperCase()} `, PASSWORD));
    expect(url).toBe("/dashboard");
    expect(await getCurrentUser()).toMatchObject({
      userId: tenant.staff.id,
      pharmacyId: tenant.pharmacyId,
      role: "staff",
    });
  });

  it("gives the same answer for a wrong password, unknown email, disabled account and no input", async () => {
    const disabled = await makeUser(tenant.pharmacyId, "staff", "Gone", { active: false });
    const wrong = { error: "Wrong email or password." };
    expect(await attempt(tenant.owner.email, "not-the-password")).toEqual(wrong);
    expect(await attempt(uniqueEmail("nobody"), PASSWORD)).toEqual(wrong);
    expect(await attempt(disabled.email, PASSWORD)).toEqual(wrong);
    expect(await login({}, new FormData())).toEqual(wrong);
    expect(cookieJar.size).toBe(0);
  });

  it("does not treat the email as a query operator", async () => {
    const state = await login({}, form({ email: '{"$ne":null}', password: PASSWORD }));
    expect(state.error).toBe("Wrong email or password.");
  });
});

describe("login rate limit", () => {
  const fail = async (email: string, times: number) => {
    for (let i = 0; i < times; i++)
      expect((await attempt(email, "wrong-password")).error).toBe("Wrong email or password.");
  };
  const locked = { error: "Too many attempts. Try again in 15 minutes." };

  it("locks the email after 8 failures, even for the right password", async () => {
    const user = await makeUser(tenant.pharmacyId, "staff", "Locked");
    await fail(user.email, 8);
    expect(await attempt(user.email, "wrong-password")).toEqual(locked);
    expect(await attempt(user.email, PASSWORD)).toEqual(locked);
    expect(await attempt(` ${user.email.toUpperCase()}`, PASSWORD)).toEqual(locked);
    expect(cookieJar.size).toBe(0);

    // other people are not affected
    expect(await redirectOf(attempt(tenant.owner.email, PASSWORD))).toBe("/dashboard");
  });

  it("lets the person in again after 15 minutes", async () => {
    const user = await makeUser(tenant.pharmacyId, "staff", "Waits");
    const start = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    await fail(user.email, 8);
    clock.mockReturnValue(start + 15 * 60_000 - 1);
    expect(await attempt(user.email, PASSWORD)).toEqual(locked);
    clock.mockReturnValue(start + 15 * 60_000 + 1);
    expect(await redirectOf(attempt(user.email, PASSWORD))).toBe("/dashboard");
  });

  it("starts counting again after a successful sign-in", async () => {
    const user = await makeUser(tenant.pharmacyId, "staff", "Reset");
    await fail(user.email, 7);
    await redirectOf(attempt(user.email, PASSWORD));
    await fail(user.email, 8);
    expect(await attempt(user.email, PASSWORD)).toEqual(locked);
  });

  it("also limits emails that have no account", async () => {
    const email = uniqueEmail("ghost");
    await fail(email, 8);
    expect(await attempt(email, "wrong-password")).toEqual(locked);
  });

  it("limits guesses that are sent at the same time", async () => {
    const user = await makeUser(tenant.pharmacyId, "staff", "Burst");
    const results = await Promise.all(
      Array.from({ length: 30 }, (_, i) => attempt(user.email, `guess-number-${i}`)),
    );
    const checked = results.filter((r) => r.error === "Wrong email or password.");
    expect(checked.length).toBeLessThanOrEqual(8);
  });
});

describe("demo and logout", () => {
  it("refuses the demo when it is turned off", async () => {
    const users = await User.countDocuments();
    expect(await startDemo({}, form({ role: "owner" }))).toEqual({
      error: "The demo is turned off.",
    });
    expect(await User.countDocuments()).toBe(users);
  });

  it.each([
    ["owner", "owner"],
    ["staff", "staff"],
    ["admin", "owner"],
  ])("demo role %s signs in as %s", async (asked, got) => {
    process.env.ENABLE_DEMO = "true";
    expect(await redirectOf(startDemo({}, form({ role: asked })))).toBe("/dashboard");
    const me = await getCurrentUser();
    expect(me).toMatchObject({ role: got });
    expect(me!.pharmacy.isDemo).toBe(true);
    expect(me!.pharmacyId).not.toBe(tenant.pharmacyId);
  });

  it("logout removes the cookie and redirects to the sign-in page", async () => {
    await redirectOf(attempt(tenant.owner.email, PASSWORD));
    expect(cookieJar.has(COOKIE)).toBe(true);
    expect(await redirectOf(logout())).toBe("/login");
    expect(cookieJar.has(COOKIE)).toBe(false);
    expect(await getCurrentUser()).toBeNull();
  });
});
