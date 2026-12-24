import { flushAfter, requestHeaders } from "./next-runtime";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { login, register, requestPasswordReset, resetPassword } from "@/app/(auth)/actions";
import { changeOwnPassword } from "@/app/(app)/account/actions";
import { resetMemberPassword, setMemberActive } from "@/app/(app)/team/actions";
import { GET as health } from "@/app/api/health/route";
import { eq } from "drizzle-orm";
import { throttles, users } from "@/db/schema";
import { db } from "@/lib/db";
import { removeExpiredAttempts, takeAttempt, throttleKey } from "@/lib/throttle";
import { isResetTokenValid } from "@/services/password-reset";
import { count, setupDb, teardownDb, userById } from "./helpers";
import {
  currentUserFor,
  form,
  makeTenant,
  makeUser,
  PASSWORD,
  redirectOf,
  signInAs,
  signOut,
  uniqueEmail,
  type Tenant,
} from "./app-helpers";

const NEW = "a-brand-new-password";
let tenant: Tenant;
let mails: { to: string[]; text: string }[];
const realFetch = globalThis.fetch;

beforeAll(async () => {
  await setupDb();
  tenant = await makeTenant("Reset");
});
afterAll(teardownDb);

beforeEach(() => {
  signOut();
  requestHeaders.clear();
  mails = [];
  // made-up settings and a fake provider: nothing leaves this computer
  vi.stubEnv("RESEND_API_KEY", "test-key");
  vi.stubEnv("MAIL_FROM", "MediTrack <no-reply@example.test>");
  vi.stubEnv("APP_URL", "https://meditrack.example.test/");
  globalThis.fetch = async (_input, init) => {
    mails.push(JSON.parse(String(init?.body)));
    return new Response("{}", { status: 200 });
  };
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  globalThis.fetch = realFetch;
});

async function ask(email: string) {
  const state = await requestPasswordReset({}, form({ email }));
  await flushAfter();
  return state;
}

const tokenFrom = (text: string) => /token=([\w-]+)/.exec(text)![1];

async function linkFor(email: string) {
  await ask(email);
  return tokenFrom(mails.at(-1)!.text);
}

const redeem = (token: string, password = NEW, confirm = password) =>
  resetPassword({}, form({ token, password, confirm }));

const signIn = (email: string, password: string) => login({}, form({ email, password }));
const person = (name: string) => makeUser(tenant.pharmacyId, "staff", name);
const sent = expect.stringContaining("If that email has an account");

describe("asking for a reset link", () => {
  it("emails a link on the configured address and stores only a hash", async () => {
    const user = await person("Asha");
    expect(await ask(`  ${user.email.toUpperCase()} `)).toEqual({ ok: true, message: sent });

    expect(mails).toHaveLength(1);
    expect(mails[0].to).toEqual([user.email]);
    expect(mails[0].text).toContain("https://meditrack.example.test/reset-password?token=");
    const token = tokenFrom(mails[0].text);
    const stored = await userById(user.id);
    expect(stored.resetTokenHash).toHaveLength(64);
    expect(stored.resetTokenHash).not.toContain(token);
    expect(stored.resetExpires!.getTime()).toBeGreaterThan(Date.now() + 29 * 60_000);
  });

  it("answers the same for unknown, disabled and demo accounts, and sends nothing", async () => {
    const gone = await makeUser(tenant.pharmacyId, "staff", "Gone", { active: false });
    const demo = await makeTenant("Demo", { isDemo: true });
    for (const email of [uniqueEmail("nobody"), gone.email, demo.owner.email])
      expect(await ask(email)).toEqual({ ok: true, message: sent });
    expect(mails).toHaveLength(0);
  });

  it("allows three requests an hour for one email", async () => {
    const user = await person("Often");
    for (let i = 0; i < 3; i++) expect((await ask(user.email)).ok).toBe(true);
    expect((await ask(user.email)).error).toContain("Too many requests");
    expect(mails).toHaveLength(3);
  });

  it("rejects something that is not an email", async () => {
    expect((await ask("not-an-email")).error).toBe("Enter a valid email");
  });

  it("says so on a live server with no email service", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("RESEND_API_KEY", "");
    const user = await person("Offline");
    expect((await ask(user.email)).error).toContain("not set up");
    expect((await userById(user.id)).resetTokenHash).toBeNull();
  });

  it("prints the link instead when developing without email", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const user = await person("Developer");
    expect((await ask(user.email)).message).toContain("server terminal");
    expect(log.mock.calls.flat().join(" ")).toContain("/reset-password?token=");
    expect(mails).toHaveLength(0);
  });
});

describe("using a reset link", () => {
  it("changes the password, ends old sessions and works only once", async () => {
    const user = await person("Ravi");
    const oldSession = await signInAs(user);
    signOut();
    const token = await linkFor(user.email);

    expect(await redirectOf(redeem(token))).toBe("/login?reset=1");
    expect(await currentUserFor(oldSession)).toBeNull();
    signOut();
    expect((await signIn(user.email, PASSWORD)).error).toBe("Wrong email or password.");
    expect(await redirectOf(signIn(user.email, NEW))).toBe("/dashboard");
    expect((await redeem(token)).error).toContain("expired or was already used");
  });

  it("works only once when sent twice together", async () => {
    const user = await person("Twice");
    const token = await linkFor(user.email);
    const results = await Promise.all(
      ["first-password-1", "second-password-2"].map((password) =>
        redeem(token, password).then(
          (state) => (state.error ? "refused" : "changed"),
          () => "changed", // the redirect after success
        ),
      ),
    );
    expect(results.sort()).toEqual(["changed", "refused"]);
  });

  it("refuses a wrong, empty or expired link", async () => {
    const user = await person("Late");
    const token = await linkFor(user.email);
    for (const bad of ["", "x".repeat(43)])
      expect((await redeem(bad)).error).toContain("expired or was already used");
    await db()
      .update(users)
      .set({ resetExpires: new Date(Date.now() - 1000) })
      .where(eq(users.id, user.id));
    expect(await isResetTokenValid(token)).toBe(false);
    expect((await redeem(token)).error).toContain("expired or was already used");
    expect(await redirectOf(signIn(user.email, PASSWORD))).toBe("/dashboard");
  });

  it("keeps the link usable after a typing mistake", async () => {
    const user = await person("Typo");
    const token = await linkFor(user.email);
    expect((await redeem(token, NEW, `${NEW}x`)).error).toBe("The two passwords do not match.");
    expect((await redeem(token, "short")).error).toBe("Use at least 8 characters");
    expect(await isResetTokenValid(token)).toBe(true);
  });

  it("replaces the older link when a new one is asked for", async () => {
    const user = await person("Newer");
    const first = await linkFor(user.email);
    const second = await linkFor(user.email);
    expect(await isResetTokenValid(first)).toBe(false);
    expect(await isResetTokenValid(second)).toBe(true);
  });

  it("lifts a sign-in lock caused by the forgotten password", async () => {
    const user = await person("Locked");
    for (let i = 0; i < 9; i++) await signIn(user.email, "wrong-password");
    const token = await linkFor(user.email);
    await redirectOf(redeem(token));
    expect(await redirectOf(signIn(user.email, NEW))).toBe("/dashboard");
  });

  it.each([
    [
      "the person changes their password",
      async (user: { id: string; email: string; name: string }) => {
        await signInAs(user);
        await changeOwnPassword({}, form({ current: PASSWORD, next: "changed-by-self" }));
      },
    ],
    [
      "the owner resets it",
      async (user: { id: string }) => {
        await signInAs(tenant.owner);
        await resetMemberPassword({}, form({ userId: user.id }));
      },
    ],
    [
      "the account is disabled, even if enabled again",
      async (user: { id: string }) => {
        await signInAs(tenant.owner);
        await setMemberActive({}, form({ userId: user.id, active: "false" }));
        await setMemberActive({}, form({ userId: user.id, active: "true" }));
      },
    ],
  ])("is cancelled when %s", async (_name, change) => {
    const user = await person("Cancelled");
    const token = await linkFor(user.email);
    await change(user);
    expect(await isResetTokenValid(token)).toBe(false);
  });
});

describe("shared attempt counter", () => {
  it("lets exactly the limit through when attempts arrive together", async () => {
    const key = throttleKey("test", uniqueEmail());
    const results = await Promise.all(
      Array.from({ length: 30 }, () => takeAttempt(key, 8, 60_000)),
    );
    expect(results.filter(Boolean)).toHaveLength(8);
  });

  it("is cleared out once its window has passed", async () => {
    const done = throttleKey("test", uniqueEmail());
    const running = throttleKey("test", uniqueEmail());
    await takeAttempt(done, 8, -1000);
    await takeAttempt(running, 8, 60_000);
    await removeExpiredAttempts();
    expect(await count(throttles, eq(throttles.id, done))).toBe(0);
    expect(await count(throttles, eq(throttles.id, running))).toBe(1);
  });
});

describe("limits when the host tells us the visitor's address", () => {
  const locked = { error: "Too many attempts. Try again in 15 minutes." };
  const from = (ip: string) => {
    vi.stubEnv("CLIENT_IP_HEADER", "x-real-ip");
    requestHeaders.set("x-real-ip", ip);
  };

  it("does not let a stranger lock someone out", async () => {
    const user = await person("Target");
    from("203.0.113.1");
    for (let i = 0; i < 8; i++) await signIn(user.email, "wrong-password");
    expect(await signIn(user.email, "wrong-password")).toEqual(locked);
    from("198.51.100.7");
    expect(await redirectOf(signIn(user.email, PASSWORD))).toBe("/dashboard");
  });

  it("still caps guesses at one email spread over many addresses", async () => {
    const user = await person("Spread");
    for (let i = 0; i < 50; i++) {
      from(`10.1.0.${i}`);
      await signIn(user.email, "wrong-password");
    }
    from("10.1.1.1");
    expect(await signIn(user.email, PASSWORD)).toEqual(locked);
  });

  it("caps one address that tries many emails", async () => {
    from("192.0.2.9");
    for (let i = 0; i < 40; i++) await signIn(uniqueEmail("spray"), "wrong-password");
    expect(await signIn(uniqueEmail("spray"), "wrong-password")).toEqual(locked);
  });

  it("caps new workspaces from one address", async () => {
    from("192.0.2.10");
    const signUp = () =>
      register(
        {},
        form({
          pharmacyName: "Spam Pharmacy",
          name: "Spam Owner",
          email: tenant.owner.email, // already taken, so nothing is created
          password: "long-enough-password",
          currency: "INR",
          timezone: "Asia/Kolkata",
        }),
      );
    for (let i = 0; i < 5; i++) expect((await signUp()).error).toContain("already registered");
    expect((await signUp()).error).toContain("Too many new workspaces");
  });
});

describe("protecting the mail service", () => {
  it("sends one account at most five links a day, and keeps the last one working", async () => {
    const user = await person("Flooded");
    vi.stubEnv("CLIENT_IP_HEADER", "x-real-ip");
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (let i = 0; i < 6; i++) {
      requestHeaders.set("x-real-ip", `10.2.0.${i}`);
      await ask(user.email);
    }
    expect(mails).toHaveLength(5);
    expect(await isResetTokenValid(tokenFrom(mails[4].text))).toBe(true);
  });

  it("will not put a live link on an unencrypted address", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_URL", "http://meditrack.example.test");
    const user = await person("Plain");
    expect((await ask(user.email)).error).toContain("not set up");
    expect(mails).toHaveLength(0);
  });
});

describe("health check", () => {
  it("answers yes with a working database, and no without a sign-in secret", async () => {
    expect(await (await health()).json()).toEqual({ ok: true });
    vi.stubEnv("AUTH_SECRET", "too-short");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await health();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false });
  });
});
