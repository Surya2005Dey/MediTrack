import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { connectDb } from "@/lib/db";
import { mailEnabled, sendMail } from "@/lib/mail";
import { throttleKey, withinLimits } from "@/lib/throttle";
import { Pharmacy, User } from "@/models";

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
  await connectDb();
  const user = await User.findOne({ email, active: true }).lean();
  if (!user) return;
  const pharmacy = await Pharmacy.findById(user.pharmacyId).select("isDemo").lean();
  if (!pharmacy || pharmacy.isDemo) return;

  // Keeps one inbox, and the mail service's daily allowance, from being used up. Checked before
  // the token is replaced, so a link that already arrived keeps working.
  const allowed = await withinLimits(
    [
      [throttleKey("reset-mail", String(user._id)), 5],
      [throttleKey("reset-mail"), 80],
    ],
    24 * 60 * 60_000,
  );
  if (!allowed) {
    console.error("Reset email not sent: the daily limit is reached");
    return;
  }

  const token = randomBytes(32).toString("base64url");
  await User.updateOne(
    { _id: user._id },
    {
      resetTokenHash: hashToken(token),
      resetExpires: new Date(Date.now() + RESET_MINUTES * 60_000),
    },
  );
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

const openRequest = (token: string) => ({
  resetTokenHash: hashToken(token),
  resetExpires: { $gt: new Date() },
  active: true,
});

export async function isResetTokenValid(token: string) {
  await connectDb();
  return Boolean(await User.exists(openRequest(token)));
}

/** Sets the new password and ends every session. Returns the email, or null for a dead link. */
export async function redeemResetToken(token: string, password: string): Promise<string | null> {
  if (!(await isResetTokenValid(token))) return null;
  const passwordHash = await bcrypt.hash(password, 12);
  // matching on the token again makes the link work only once, even if sent twice together
  const user = await User.findOneAndUpdate(openRequest(token), {
    $set: { passwordHash },
    $inc: { sessionVersion: 1 },
    $unset: { resetTokenHash: 1, resetExpires: 1 },
  }).lean();
  return user?.email ?? null;
}
