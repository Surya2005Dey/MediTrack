"use server";

import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { pharmacies, users } from "@/db/schema";
import { createSession, destroySession } from "@/lib/auth";
import { clientIp } from "@/lib/client-ip";
import { db, inTransaction } from "@/lib/db";
import { createDemoWorkspace } from "@/lib/demo";
import { AppError, reason, toActionError, type ActionState } from "@/lib/errors";
import { newPassword } from "@/lib/password";
import { clearAttempts, takeAttempt, throttleKey, withinLimits, type Limit } from "@/lib/throttle";
import {
  redeemResetToken,
  RESET_MINUTES,
  resetMode,
  sendResetLink,
} from "@/services/password-reset";

const registerSchema = z.object({
  pharmacyName: z.string().trim().min(2, "Enter the pharmacy name").max(100),
  name: z.string().trim().min(2, "Enter your name").max(80),
  email: z.email("Enter a valid email").max(200),
  password: newPassword,
  currency: z.enum(["INR", "USD", "EUR", "GBP", "BDT", "NPR", "PKR", "LKR"]),
  timezone: z.string().max(60),
});

const HOUR_MS = 60 * 60_000;

function isTimeZone(value: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export async function register(_: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const data = registerSchema.parse(Object.fromEntries(formData));
    const email = data.email.toLowerCase();
    const ip = await clientIp();
    if (!(await takeAttempt(throttleKey("register", ip ?? ""), ip ? 5 : 30, HOUR_MS)))
      throw new AppError("Too many new workspaces from here. Try again in an hour.");
    const [taken] = await db().select({ id: users.id }).from(users).where(eq(users.email, email));
    if (taken) throw new AppError("This email is already registered.");

    const timezone = isTimeZone(data.timezone) ? data.timezone : "Asia/Kolkata";
    const passwordHash = await bcrypt.hash(data.password, 12);
    // both or neither: a failure must not leave a pharmacy that nobody can open
    const userId = await inTransaction(async (tx) => {
      const [pharmacy] = await tx
        .insert(pharmacies)
        .values({ name: data.pharmacyName, currency: data.currency, timezone })
        .returning({ id: pharmacies.id });
      const [user] = await tx
        .insert(users)
        .values({ pharmacyId: pharmacy.id, name: data.name, email, passwordHash, role: "owner" })
        .returning({ id: users.id });
      return user.id;
    });
    await createSession(userId);
  } catch (err) {
    return toActionError(err);
  }
  redirect("/dashboard");
}

const WINDOW_MS = 15 * 60_000;
const MAX_ATTEMPTS = 8;

/*
 * With a known address the tight limit is per email AND address, so a stranger guessing at
 * someone's password does not lock that person out. Without one it is per email.
 */
function signInLimits(email: string, ip: string | null): Limit[] {
  if (!ip) return [[throttleKey("login", email), MAX_ATTEMPTS]];
  return [
    [throttleKey("login-from", ip), 40],
    [throttleKey("login", `${email} ${ip}`), MAX_ATTEMPTS],
    [throttleKey("login", email), 50],
  ];
}

// compared against when there is no such account, so both cases take the same time
let decoy: Promise<string> | undefined;

export async function login(_: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const email = String(formData.get("email") ?? "")
      .trim()
      .toLowerCase();
    const password = String(formData.get("password") ?? "");

    // counted before the slow password check, so guesses sent together cannot all slip past
    const ip = await clientIp();
    const limits = signInLimits(email, ip);
    if (!(await withinLimits(limits, WINDOW_MS)))
      throw new AppError("Too many attempts. Try again in 15 minutes.");

    const [user] = await db().select().from(users).where(eq(users.email, email));
    const hash = user?.active
      ? user.passwordHash
      : await (decoy ??= bcrypt.hash("no such account", 12));
    const matches = await bcrypt.compare(password, hash);
    if (!user?.active || !matches) throw new AppError("Wrong email or password.");
    // the address-wide count stays: one good password must not buy more guesses at others
    for (const [key] of ip ? limits.slice(1) : limits) await clearAttempts(key);
    await createSession(user.id, user.sessionVersion);
  } catch (err) {
    return toActionError(err);
  }
  redirect("/dashboard");
}

export async function startDemo(_: ActionState, formData: FormData): Promise<ActionState> {
  try {
    if (process.env.ENABLE_DEMO !== "true") throw new AppError("The demo is turned off.");
    // every visit writes a whole sample pharmacy, so a script must not be able to loop on it
    const ip = await clientIp();
    const limits: Limit[] = [[throttleKey("demo"), 100]];
    if (ip) limits.unshift([throttleKey("demo", ip), 10]);
    if (!(await withinLimits(limits, HOUR_MS)))
      throw new AppError("The demo is busy. Try again in an hour.");
    const role = formData.get("role") === "staff" ? "staff" : "owner";
    await createSession(await createDemoWorkspace(role));
  } catch (err) {
    return toActionError(err);
  }
  redirect("/dashboard");
}

export async function requestPasswordReset(
  _: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const email = z
      .email("Enter a valid email")
      .max(200)
      .parse(
        String(formData.get("email") ?? "")
          .trim()
          .toLowerCase(),
      );
    const mode = resetMode();
    if (mode === "off") throw new AppError("Password reset by email is not set up on this server.");
    const ip = await clientIp();
    const limits: Limit[] = ip
      ? [
          [throttleKey("forgot-from", ip), 10],
          [throttleKey("forgot", `${email} ${ip}`), 3],
          [throttleKey("forgot", email), 10],
        ]
      : [[throttleKey("forgot", email), 3]];
    if (!(await withinLimits(limits, HOUR_MS)))
      throw new AppError("Too many requests for this email. Try again in an hour.");

    // sent after the reply, so the wait is the same whether or not the account exists
    after(() => sendResetLink(email).catch((err) => console.error("Reset link failed:", reason(err))));

    const sent = `If that email has an account, a reset link is on its way. It works for ${RESET_MINUTES} minutes.`;
    return {
      ok: true,
      message:
        mode === "console"
          ? `${sent} Email is not set up here, so the link is printed in the server terminal.`
          : sent,
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function resetPassword(_: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const password = newPassword.parse(formData.get("password"));
    if (password !== formData.get("confirm"))
      throw new AppError("The two passwords do not match.");
    const email = await redeemResetToken(String(formData.get("token") ?? ""), password);
    if (!email)
      throw new AppError("This reset link has expired or was already used. Ask for a new one.");
    // the forgotten password may have used up the sign-in attempts
    for (const [key] of signInLimits(email, await clientIp()).slice(-2)) await clearAttempts(key);
    await destroySession();
  } catch (err) {
    return toActionError(err);
  }
  redirect("/login?reset=1");
}

export async function logout() {
  await destroySession();
  redirect("/login");
}
