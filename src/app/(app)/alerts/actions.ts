"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { notifications } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { toActionError, type ActionState } from "@/lib/errors";
import { isId } from "@/lib/ids";
import { runAlertJob } from "@/services/alerts";

// the unread badge lives in the layout, so the whole tree is refreshed
const refresh = () => revalidatePath("/", "layout");

export async function checkNow(): Promise<ActionState> {
  const user = await requireUser();
  try {
    const { created, total } = await runAlertJob(user.pharmacyId);
    refresh();
    return {
      ok: true,
      message: total
        ? `Checked. ${created} new, ${total} active in total.`
        : "Checked. Nothing needs attention.",
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function markRead(formData: FormData) {
  const user = await requireUser();
  const id = formData.get("id");
  if (!isId(id)) return;
  await db()
    .update(notifications)
    .set({ read: true })
    .where(and(eq(notifications.id, id), eq(notifications.pharmacyId, user.pharmacyId)));
  refresh();
}

export async function markAllRead() {
  const user = await requireUser();
  await db()
    .update(notifications)
    .set({ read: true })
    .where(and(eq(notifications.pharmacyId, user.pharmacyId), eq(notifications.read, false)));
  refresh();
}
