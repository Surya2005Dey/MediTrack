import "./next-runtime";
import bcrypt from "bcryptjs";
import { SignJWT } from "jose";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { changeOwnPassword } from "@/app/(app)/account/actions";
import { resetMemberPassword, setMemberActive } from "@/app/(app)/team/actions";
import { createMedicine } from "@/app/(app)/inventory/actions";
import { login } from "@/app/(auth)/actions";
import { eq } from "drizzle-orm";
import { medicines, users } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  currentUserFor,
  form,
  makeTenant,
  PASSWORD,
  redirectOf,
  sessionToken,
  signInAs,
  signOut,
  snapshot,
  restoreToken,
  type Tenant,
} from "./app-helpers";
import { count, setupDb, teardownDb, userById } from "./helpers";

let tenant: Tenant;

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(async () => {
  tenant = await makeTenant("Session");
  signOut();
});

const NEXT = "a-brand-new-password";
const change = (current: string, next: string) =>
  changeOwnPassword({}, form({ current, next }));
const medicine = (name: string) =>
  createMedicine(
    {},
    form({
      name,
      genericName: "",
      form: "Tablet",
      unit: "tablet",
      shelf: "",
      reorderLevel: 0,
    }),
  );

describe("session token", () => {
  const sign = (sub: string, key: string, expires: string | number = "1h", v = 0) =>
    new SignJWT({ v })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(sub)
      .setExpirationTime(expires)
      .sign(new TextEncoder().encode(key));

  it("accepts its own token and rejects forged, expired or unsigned ones", async () => {
    const real = await signInAs(tenant.owner);
    expect((await getCurrentUser())?.userId).toBe(tenant.owner.id);

    const secret = process.env.AUTH_SECRET!;
    const [header, , signature] = real.split(".");
    const other = Buffer.from(JSON.stringify({ sub: tenant.staff.id, v: 0 })).toString("base64url");
    const none = `${Buffer.from('{"alg":"none"}').toString("base64url")}.${other}.`;
    const bad = [
      "rubbish",
      await sign(tenant.owner.id, "some-other-secret-that-is-32-characters-long"),
      await sign(tenant.owner.id, secret, Math.floor(Date.now() / 1000) - 10),
      await sign(tenant.owner.id, secret, "1h", 5),
      `${header}.${other}.${signature}`,
      none,
    ];
    for (const token of bad) expect(await currentUserFor(token)).toBeNull();
  });

  it("ignores a properly signed token whose id is not one of ours", async () => {
    // sign-ins made before the change of database carry a different kind of id
    const old = await sign("66f1a2b3c4d5e6f7a8b9c0d1", process.env.AUTH_SECRET!);
    expect(await currentUserFor(old)).toBeNull();
  });

  it("stops working when the account is deleted", async () => {
    const token = await signInAs(tenant.staff);
    await db().delete(users).where(eq(users.id, tenant.staff.id));
    expect(await currentUserFor(token)).toBeNull();
  });
});

describe("changing your own password", () => {
  it.each(["owner", "staff"] as const)(
    "%s: keeps this browser signed in and ends every other session",
    async (role) => {
      const account = tenant[role];
      const laptop = await signInAs(account);
      const phone = await signInAs(account);

      restoreToken(phone);
      expect(await change(PASSWORD, NEXT)).toMatchObject({ ok: true });
      const fresh = sessionToken()!;

      expect((await currentUserFor(fresh))?.userId).toBe(account.id);
      expect(await currentUserFor(phone)).toBeNull();
      expect(await currentUserFor(laptop)).toBeNull();

      restoreToken(laptop);
      const before = await snapshot();
      expect(await redirectOf(medicine("After sign out"))).toBe("/login");
      expect(await snapshot()).toBe(before);

      signOut();
      expect((await login({}, form({ email: account.email, password: PASSWORD }))).error).toBe(
        "Wrong email or password.",
      );
      expect(
        await redirectOf(login({}, form({ email: account.email, password: NEXT }))),
      ).toBe("/dashboard");
      expect((await getCurrentUser())?.userId).toBe(account.id);
    },
  );

  it("refuses a wrong current password and changes nothing", async () => {
    const token = await signInAs(tenant.owner);
    const before = await snapshot();
    expect(await change("not-it-at-all", NEXT)).toEqual({
      error: "Your current password is wrong.",
    });
    expect(await snapshot()).toBe(before);
    expect((await currentUserFor(token))?.userId).toBe(tenant.owner.id);
  });

  it.each([
    ["too short", "1234567"],
    ["too long", "x".repeat(73)],
  ])("refuses a new password that is %s", async (_label, next) => {
    await signInAs(tenant.owner);
    const before = await snapshot();
    expect((await change(PASSWORD, next)).error).toBeTruthy();
    expect(await snapshot()).toBe(before);
  });

  it("shows a clean message for a short new password", async () => {
    await signInAs(tenant.owner);
    expect((await change(PASSWORD, "short")).error).toBe("Use at least 8 characters");
  });

  it("is turned off in the demo", async () => {
    const demo = await makeTenant("Demo", { isDemo: true });
    await signInAs(demo.owner);
    const before = await snapshot();
    expect(await change(PASSWORD, NEXT)).toEqual({
      error: "Passwords cannot be changed in the demo.",
    });
    expect(await snapshot()).toBe(before);
  });

  it("requires a session", async () => {
    expect(await redirectOf(change(PASSWORD, NEXT))).toBe("/login");
  });
});

describe("owner actions on a team member", () => {
  it("resetting a password ends the member's sessions and replaces the password", async () => {
    const member = await signInAs(tenant.staff);
    await signInAs(tenant.owner);
    const state = await resetMemberPassword({}, form({ userId: tenant.staff.id }));
    expect(state.ok).toBe(true);
    const temporary = /New password: (\S+) /.exec(state.message!)![1];
    expect(temporary).toHaveLength(12);

    expect(await currentUserFor(member)).toBeNull();
    const user = await userById(tenant.staff.id);
    expect(user.sessionVersion).toBe(1);
    expect(await bcrypt.compare(PASSWORD, user.passwordHash)).toBe(false);

    signOut();
    expect(
      await redirectOf(login({}, form({ email: tenant.staff.email, password: temporary }))),
    ).toBe("/dashboard");
    expect((await getCurrentUser())?.userId).toBe(tenant.staff.id);
  });

  it("disabling an account cuts off its open session at once", async () => {
    const member = await signInAs(tenant.staff);
    const owner = await signInAs(tenant.owner);
    expect(await setMemberActive({}, form({ userId: tenant.staff.id, active: "false" }))).toEqual({
      ok: true,
    });

    restoreToken(member);
    expect(await getCurrentUser()).toBeNull();
    expect(await redirectOf(medicine("While disabled"))).toBe("/login");
    expect(await count(medicines, eq(medicines.name, "While disabled"))).toBe(0);
    signOut();
    expect((await login({}, form({ email: tenant.staff.email, password: PASSWORD }))).error).toBe(
      "Wrong email or password.",
    );

    restoreToken(owner);
    await setMemberActive({}, form({ userId: tenant.staff.id, active: "true" }));
    signOut();
    expect(
      await redirectOf(login({}, form({ email: tenant.staff.email, password: PASSWORD }))),
    ).toBe("/dashboard");
  });
});
