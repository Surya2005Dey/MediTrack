"use server";

import bcrypt from "bcryptjs";
import { createSession, requireUser } from "@/lib/auth";
import { AppError, toActionError, type ActionState } from "@/lib/errors";
import { newPassword } from "@/lib/password";
import { User } from "@/models";

export async function changeOwnPassword(_: ActionState, formData: FormData): Promise<ActionState> {
  const me = await requireUser();
  try {
    if (me.pharmacy.isDemo) throw new AppError("Passwords cannot be changed in the demo.");
    const current = String(formData.get("current") ?? "");
    const next = newPassword.parse(formData.get("next"));

    const user = await User.findOne({ _id: me.userId, pharmacyId: me.pharmacyId }).lean();
    if (!user || !(await bcrypt.compare(current, user.passwordHash)))
      throw new AppError("Your current password is wrong.");

    const updated = await User.findOneAndUpdate(
      { _id: me.userId, pharmacyId: me.pharmacyId },
      {
        passwordHash: await bcrypt.hash(next, 12),
        $inc: { sessionVersion: 1 },
        $unset: { resetTokenHash: 1, resetExpires: 1 },
      },
      { returnDocument: "after" },
    ).lean();
    // keep this browser signed in; every other session ends
    await createSession(me.userId, updated!.sessionVersion);
    return { ok: true, message: "Password changed. Other devices have been signed out." };
  } catch (err) {
    return toActionError(err);
  }
}
