"use server";

import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { and, asc, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { users } from "@/db/schema";
import { requireOwner } from "@/lib/auth";
import { db, inTransaction } from "@/lib/db";
import { AppError, toActionError, type ActionState } from "@/lib/errors";
import { idSchema } from "@/lib/ids";

const memberSchema = z.object({
  name: z.string().trim().min(2, "Enter the person's name").max(80),
  email: z.email("Enter a valid email").max(200),
  role: z.enum(["staff", "owner"]),
});

/** 12 readable characters, about 72 bits of randomness */
const temporaryPassword = () => randomBytes(9).toString("base64url");

export async function addMember(_: ActionState, formData: FormData): Promise<ActionState> {
  const owner = await requireOwner();
  try {
    // demo accounts are throw-away: do not let them reserve real email addresses
    if (owner.pharmacy.isDemo) throw new AppError("Adding people is turned off in the demo.");
    const data = memberSchema.parse(Object.fromEntries(formData));
    const email = data.email.toLowerCase();
    const [taken] = await db().select({ id: users.id }).from(users).where(eq(users.email, email));
    if (taken) throw new AppError("This email is already registered.");

    const password = temporaryPassword();
    await db().insert(users).values({
      pharmacyId: owner.pharmacyId,
      name: data.name,
      email,
      role: data.role,
      passwordHash: await bcrypt.hash(password, 12),
    });
    revalidatePath("/team");
    return {
      ok: true,
      message: `${data.name} added. Temporary password: ${password} (shown only once).`,
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function setMemberActive(_: ActionState, formData: FormData): Promise<ActionState> {
  const owner = await requireOwner();
  try {
    const userId = idSchema.parse(formData.get("userId"));
    const active = formData.get("active") === "true";
    if (userId === owner.userId) throw new AppError("You cannot disable your own account.");

    await inTransaction(async (tx) => {
      // The owners are locked first, so two of them cannot disable each other at the same
      // moment: the second one waits, then sees that the first is already disabled.
      const owners = await tx
        .select({ id: users.id, active: users.active })
        .from(users)
        .where(and(eq(users.pharmacyId, owner.pharmacyId), eq(users.role, "owner")))
        .orderBy(asc(users.id))
        .for("update");

      const [member] = await tx
        .update(users)
        // disabling also ends their sessions, so enabling later does not bring old ones back
        .set(
          active
            ? { active }
            : {
                active,
                sessionVersion: sql`${users.sessionVersion} + 1`,
                resetTokenHash: null,
                resetExpires: null,
              },
        )
        .where(and(eq(users.id, userId), eq(users.pharmacyId, owner.pharmacyId)))
        .returning({ role: users.role });
      if (!member) throw new AppError("Team member not found.");

      if (!active && member.role === "owner" && !owners.some((o) => o.active && o.id !== userId))
        throw new AppError("A pharmacy needs at least one active owner.");
    });
    revalidatePath("/team");
    return { ok: true };
  } catch (err) {
    return toActionError(err);
  }
}

export async function resetMemberPassword(
  _: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const owner = await requireOwner();
  try {
    if (owner.pharmacy.isDemo) throw new AppError("Password reset is turned off in the demo.");
    const userId = idSchema.parse(formData.get("userId"));
    if (userId === owner.userId)
      throw new AppError("Change your own password from your account page.");

    const password = temporaryPassword();
    const changed = await db()
      .update(users)
      .set({
        passwordHash: await bcrypt.hash(password, 12),
        sessionVersion: sql`${users.sessionVersion} + 1`,
        resetTokenHash: null,
        resetExpires: null,
      })
      .where(and(eq(users.id, userId), eq(users.pharmacyId, owner.pharmacyId)))
      .returning({ id: users.id });
    if (changed.length !== 1) throw new AppError("Team member not found.");
    return { ok: true, message: `New password: ${password} (shown only once).` };
  } catch (err) {
    return toActionError(err);
  }
}
