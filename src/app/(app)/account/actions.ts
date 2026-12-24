"use server";

import bcrypt from "bcryptjs";
import { and, eq, sql } from "drizzle-orm";
import { users } from "@/db/schema";
import { createSession, requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { AppError, toActionError, type ActionState } from "@/lib/errors";
import { newPassword } from "@/lib/password";
import { clearAttempts, takeAttempt, throttleKey } from "@/lib/throttle";

export async function changeOwnPassword(_: ActionState, formData: FormData): Promise<ActionState> {
  const me = await requireUser();
  try {
    if (me.pharmacy.isDemo) throw new AppError("Passwords cannot be changed in the demo.");
    const current = String(formData.get("current") ?? "");
    const next = newPassword.parse(formData.get("next"));

    // someone at an unlocked till must not be able to keep guessing
    const attempts = throttleKey("password-change", me.userId);
    if (!(await takeAttempt(attempts, 8, 15 * 60_000)))
      throw new AppError("Too many attempts. Try again in 15 minutes.");

    const own = and(eq(users.id, me.userId), eq(users.pharmacyId, me.pharmacyId));
    const [user] = await db().select().from(users).where(own);
    if (!user || !(await bcrypt.compare(current, user.passwordHash)))
      throw new AppError("Your current password is wrong.");
    await clearAttempts(attempts);

    const [updated] = await db()
      .update(users)
      .set({
        passwordHash: await bcrypt.hash(next, 12),
        sessionVersion: sql`${users.sessionVersion} + 1`,
        resetTokenHash: null,
        resetExpires: null,
      })
      .where(own)
      .returning({ sessionVersion: users.sessionVersion });
    // keep this browser signed in; every other session ends
    await createSession(me.userId, updated.sessionVersion);
    return { ok: true, message: "Password changed. Other devices have been signed out." };
  } catch (err) {
    return toActionError(err);
  }
}
