"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { toActionError, type ActionState } from "@/lib/errors";
import { Notification } from "@/models";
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
  const id = String(formData.get("id") ?? "");
  if (!/^[a-f0-9]{24}$/i.test(id)) return;
  await Notification.updateOne({ _id: id, pharmacyId: user.pharmacyId }, { read: true });
  refresh();
}

export async function markAllRead() {
  const user = await requireUser();
  await Notification.updateMany({ pharmacyId: user.pharmacyId, read: false }, { read: true });
  refresh();
}
