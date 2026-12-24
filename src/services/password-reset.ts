import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { and, eq, gt, sql } from "drizzle-orm";
import { pharmacies, users } from "@/db/schema";
import { db } from "@/lib/db";
import { mailEnabled, sendMail } from "@/lib/mail";
import { throttleKey, withinLimits } from "@/lib/throttle";

export const RESET_MINUTES = 30;

// only the hash is stored, so reading the database does not give anyone a working link
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * Where the emailed link points. It is never built from the request: a forged Host header would
 * otherwise send someone's reset link to another site.
 */
function appUrl(): string | null {
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const url = process.env.APP_URL || (vercel ? `https://${vercel}` : "");
  // a live link carries a secret, so it must not travel unencrypted
  const unsafe =
    process.env.NODE_ENV === "production" && !/^https:\/\/|^http:\/\/localhost[:/]/.test(url);
  if (url) return unsafe ? null : url.replace(/\/+$/, "");
  return process.env.NODE_ENV === "production" ? null : "http://localhost:3000";
}

/** "console" is for development only: the link is printed where the server runs. */
export function resetMode(): "email" | "console" | "off" {
  if (mailEnabled() && appUrl()) return "email";
  return process.env.NODE_ENV === "production" ? "off" : "console";
}

/** Does nothing for unknown, disabled and demo accounts. The caller must not reveal which. */
export async function sendResetLink(email: string) {
  const [user] = await db()
    .select()
    .from(users)
    .where(and(eq(users.email, email), eq(users.active, true)));
  if (!user) return;
  const [pharmacy] = await db()
    .select({ isDemo: pharmacies.isDemo })
    .from(pharmacies)
    .where(eq(pharmacies.id, user.pharmacyId));
  if (!pharmacy || pharmacy.isDemo) return;

  // Keeps one inbox, and the mail service's daily allowance, from being used up. Checked before
  // the token is replaced, so a link that already arrived keeps working.
  const allowed = await withinLimits(
    [
      [throttleKey("reset-mail", user.id), 5],
      [throttleKey("reset-mail"), 80],
    ],
    24 * 60 * 60_000,
  );
  if (!allowed) {
    console.error("Reset email not sent: the daily limit is reached");
    return;
  }

  const token = randomBytes(32).toString("base64url");
  await db()
    .update(users)
    .set({
      resetTokenHash: hashToken(token),
      resetExpires: new Date(Date.now() + RESET_MINUTES * 60_000),
    })
    .where(eq(users.id, user.id));
  const link = `${appUrl()}/reset-password?token=${token}`;

  if (resetMode() === "console") {
    console.log(`Password reset link (development only): ${link}`);
    return;
  }
  await sendMail({
    to: user.email,
    subject: "Reset your MediTrack password",
    text: [
      "Hello,",
      "",
      `Open this link within ${RESET_MINUTES} minutes to choose a new password:`,
      link,
      "",
      "If you did not ask for this, ignore this email. Your password has not changed.",
    ].join("\n"),
  });
}

const openRequest = (token: string) =>
  and(
    eq(users.resetTokenHash, hashToken(token)),
    gt(users.resetExpires, new Date()),
    eq(users.active, true),
  );

export async function isResetTokenValid(token: string) {
  const found = await db().select({ id: users.id }).from(users).where(openRequest(token));
  return found.length > 0;
}

/** Sets the new password and ends every session. Returns the email, or null for a dead link. */
export async function redeemResetToken(token: string, password: string): Promise<string | null> {
  if (!(await isResetTokenValid(token))) return null;
  const passwordHash = await bcrypt.hash(password, 12);
  // matching on the token again makes the link work only once, even if sent twice together
  const [user] = await db()
    .update(users)
    .set({
      passwordHash,
      sessionVersion: sql`${users.sessionVersion} + 1`,
      resetTokenHash: null,
      resetExpires: null,
    })
    .where(openRequest(token))
    .returning({ email: users.email });
  return user?.email ?? null;
}
