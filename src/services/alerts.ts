/*
 * Turns the current forecast into stored notifications.
 *
 * Each condition has one stable key. While it holds, its notification is updated in place
 * (read state kept). When it stops holding, the notification is removed, so if the
 * condition comes back it is raised again as unread.
 *
 * Staff can read these, so titles and bodies never contain money amounts.
 */
import { and, eq, sql } from "drizzle-orm";
import { notifications, pharmacies, users, type NotificationType } from "@/db/schema";
import { db } from "@/lib/db";
import { formatDate, units } from "@/lib/format";
import { mailEnabled, sendMail } from "@/lib/mail";
import { getInsights, type Insights } from "@/services/insights";

const RETURN_WARNING_DAYS = 14;

export interface Alert {
  key: string;
  type: NotificationType;
  title: string;
  body: string;
  medicineId: string;
}

export function buildAlerts(insights: Insights, expiryAlertDays: number): Alert[] {
  const alerts: Alert[] = [];

  for (const m of insights.medicines) {
    const { medicineId, name, unit } = m;

    for (const b of m.batches) {
      const batch = `Batch ${b.batchNo}`;
      const expiry = formatDate(b.expiryDate);

      if (b.expired) {
        alerts.push({
          key: `expired:${b.id}`,
          type: "expired",
          title: `${name} has expired`,
          body: `${batch}: ${units(b.quantity, unit)} expired on ${expiry}. Remove it from the shelf.`,
          medicineId,
        });
        continue;
      }
      if (b.daysToExpiry <= expiryAlertDays) {
        alerts.push({
          key: `expiring:${b.id}`,
          type: "expiring",
          title: `${name} expires soon`,
          body: `${batch}: ${units(b.quantity, unit)} expire on ${expiry}.`,
          medicineId,
        });
      }
      if (b.atRiskQty > 0) {
        alerts.push({
          key: `at_risk:${b.id}`,
          type: "at_risk",
          title: `${name} may not sell in time`,
          body: `${batch}: about ${b.atRiskQty} of ${units(b.quantity, unit)} are likely to be unsold on ${expiry}.`,
          medicineId,
        });
        const days = b.daysToReturn;
        if (days !== undefined && days >= 0 && days <= RETURN_WARNING_DAYS) {
          alerts.push({
            key: `return_window:${b.id}`,
            type: "return_window",
            title: `Return deadline for ${name}`,
            body: `${batch}: return to ${b.supplierName} by ${formatDate(b.returnBy!)}.`,
            medicineId,
          });
        }
      }
    }

    if (m.lowStock) {
      const out = m.stock === 0;
      alerts.push({
        // separate key so that running out raises a fresh alert after "low"
        key: `${out ? "out_of_stock" : "low_stock"}:${medicineId}`,
        type: "low_stock",
        title: out ? `${name} is out of stock` : `${name} is running low`,
        body: out
          ? `Order about ${units(m.suggestedOrder, unit)}.`
          : `${units(m.stock, unit)} left. Order about ${units(m.suggestedOrder, unit)}.`,
        medicineId,
      });
    }
  }

  return alerts;
}

/** Bring stored notifications in line with the current state of one pharmacy. */
export async function syncAlerts(pharmacyId: string) {
  const [pharmacy] = await db().select().from(pharmacies).where(eq(pharmacies.id, pharmacyId));
  if (!pharmacy) throw new Error("Pharmacy not found");

  const alerts = buildAlerts(await getInsights(pharmacyId), pharmacy.expiryAlertDays);
  const keys = alerts.map((a) => a.key);

  const removed = await db()
    .delete(notifications)
    .where(
      and(
        eq(notifications.pharmacyId, pharmacyId),
        sql`not (${notifications.key} = any(${sql.param(keys)}::text[]))`,
      ),
    )
    .returning({ id: notifications.id });

  const fresh: Alert[] = [];
  // in groups: one statement can only carry so many values
  for (let at = 0; at < alerts.length; at += 1000) {
    const group = alerts.slice(at, at + 1000).map((a) => ({ pharmacyId, ...a }));
    // what gets inserted here is new; only one of two checks running together can claim it
    const inserted = await db()
      .insert(notifications)
      .values(group)
      .onConflictDoNothing()
      .returning({ key: notifications.key });
    const isNew = new Set(inserted.map((r) => r.key));
    fresh.push(...alerts.slice(at, at + 1000).filter((a) => isNew.has(a.key)));

    // the rest are already there: bring their wording up to date, keeping the read mark
    const known = group.filter((a) => !isNew.has(a.key));
    if (known.length)
      await db()
        .insert(notifications)
        .values(known)
        .onConflictDoUpdate({
          target: [notifications.pharmacyId, notifications.key],
          set: {
            type: sql`excluded.type`,
            title: sql`excluded.title`,
            body: sql`excluded.body`,
            medicineId: sql`excluded.medicine_id`,
          },
        });
  }

  return { pharmacy, fresh, total: alerts.length, resolved: removed.length };
}

/** What the daily job does for one pharmacy: sync alerts, then email owners the new ones. */
export async function runAlertJob(pharmacyId: string) {
  const { pharmacy, fresh, total, resolved } = await syncAlerts(pharmacyId);
  let emailed = 0;

  // demo accounts have made-up addresses
  if (fresh.length && !pharmacy.isDemo && mailEnabled()) {
    const owners = await db()
      .select({ email: users.email })
      .from(users)
      .where(
        and(eq(users.pharmacyId, pharmacy.id), eq(users.role, "owner"), eq(users.active, true)),
      );
    const shown = fresh.slice(0, 50);
    const text = [
      `New alerts for ${pharmacy.name}:`,
      "",
      ...shown.map((a) => `- ${a.title}. ${a.body}`),
      ...(fresh.length > shown.length ? [`…and ${fresh.length - shown.length} more.`] : []),
      "",
      "Sign in to MediTrack to act on them.",
    ].join("\n");
    const subject = `MediTrack: ${fresh.length} new alert${fresh.length === 1 ? "" : "s"}`;
    for (const owner of owners) {
      if (await sendMail({ to: owner.email, subject, text })) emailed++;
    }
  }

  return { created: fresh.length, total, resolved, emailed };
}
