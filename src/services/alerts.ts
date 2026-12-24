/*
 * Turns the current forecast into stored notifications.
 *
 * Each condition has one stable key. While it holds, its notification is updated in place
 * (read state kept). When it stops holding, the notification is removed, so if the
 * condition comes back it is raised again as unread.
 *
 * Staff can read these, so titles and bodies never contain money amounts.
 */
import { Types } from "mongoose";
import { connectDb } from "@/lib/db";
import { formatDate, units } from "@/lib/format";
import { mailEnabled, sendMail } from "@/lib/mail";
import { Notification, Pharmacy, User, type NotificationType } from "@/models";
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
  await connectDb();
  const tenantId = new Types.ObjectId(pharmacyId);
  const pharmacy = await Pharmacy.findById(tenantId).lean();
  if (!pharmacy) throw new Error("Pharmacy not found");

  const alerts = buildAlerts(await getInsights(pharmacyId), pharmacy.expiryAlertDays);

  const removed = await Notification.deleteMany({
    pharmacyId: tenantId,
    key: { $nin: alerts.map((a) => a.key) },
  });

  let fresh: Alert[] = [];
  if (alerts.length) {
    const result = await Notification.bulkWrite(
      alerts.map((a) => ({
        updateOne: {
          filter: { pharmacyId: tenantId, key: a.key },
          update: {
            $set: {
              type: a.type,
              title: a.title,
              body: a.body,
              medicineId: new Types.ObjectId(a.medicineId),
            },
            $setOnInsert: { read: false },
          },
          upsert: true,
        },
      })),
      { ordered: false },
    );
    fresh = Object.keys(result.upsertedIds).map((i) => alerts[Number(i)]);
  }

  return { pharmacy, fresh, total: alerts.length, resolved: removed.deletedCount };
}

/** What the daily job does for one pharmacy: sync alerts, then email owners the new ones. */
export async function runAlertJob(pharmacyId: string) {
  const { pharmacy, fresh, total, resolved } = await syncAlerts(pharmacyId);
  let emailed = 0;

  // demo accounts have made-up addresses
  if (fresh.length && !pharmacy.isDemo && mailEnabled()) {
    const owners = await User.find({ pharmacyId: pharmacy._id, role: "owner", active: true })
      .select("email")
      .lean();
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
