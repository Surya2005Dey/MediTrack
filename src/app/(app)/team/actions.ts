"use server";

import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireOwner } from "@/lib/auth";
import { AppError, toActionError, type ActionState } from "@/lib/errors";
import { User } from "@/models";

const memberSchema = z.object({
  name: z.string().trim().min(2, "Enter the person's name").max(80),
  email: z.email("Enter a valid email").max(200),
  role: z.enum(["staff", "owner"]),
});

// lower-cased so that it compares equal to the signed-in id however it was typed
const idSchema = z
  .string()
  .regex(/^[a-f0-9]{24}$/i, "Invalid id")
  .transform((v) => v.toLowerCase());

/** 12 readable characters, about 72 bits of randomness */
const temporaryPassword = () => randomBytes(9).toString("base64url");

export async function addMember(_: ActionState, formData: FormData): Promise<ActionState> {
  const owner = await requireOwner();
  try {
    // demo accounts are throw-away: do not let them reserve real email addresses
    if (owner.pharmacy.isDemo) throw new AppError("Adding people is turned off in the demo.");
    const data = memberSchema.parse(Object.fromEntries(formData));
    const email = data.email.toLowerCase();
    if (await User.exists({ email })) throw new AppError("This email is already registered.");

    const password = temporaryPassword();
    await User.create({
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

    const member = await User.findOneAndUpdate(
      { _id: userId, pharmacyId: owner.pharmacyId },
      // disabling also ends their sessions, so enabling later does not bring old ones back
      active
        ? { active }
        : { active, $inc: { sessionVersion: 1 }, $unset: { resetTokenHash: 1, resetExpires: 1 } },
    ).lean();
    if (!member) throw new AppError("Team member not found.");

    // two owners could disable each other at the same moment: never leave zero owners
    if (!active && member.role === "owner") {
      const owners = await User.countDocuments({
        pharmacyId: owner.pharmacyId,
        role: "owner",
        active: true,
      });
      if (owners === 0) {
        await User.updateOne({ _id: userId, pharmacyId: owner.pharmacyId }, { active: true });
        throw new AppError("A pharmacy needs at least one active owner.");
      }
    }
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
    const res = await User.updateOne(
      { _id: userId, pharmacyId: owner.pharmacyId },
      {
        passwordHash: await bcrypt.hash(password, 12),
        $inc: { sessionVersion: 1 },
        $unset: { resetTokenHash: 1, resetExpires: 1 },
      },
    );
    if (res.matchedCount !== 1) throw new AppError("Team member not found.");
    return { ok: true, message: `New password: ${password} (shown only once).` };
  } catch (err) {
    return toActionError(err);
  }
}
