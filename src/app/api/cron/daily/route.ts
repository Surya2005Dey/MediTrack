import { createHash, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { pharmacies } from "@/db/schema";
import { db } from "@/lib/db";
import { reason } from "@/lib/errors";
import { removeExpiredAttempts } from "@/lib/throttle";
import { runAlertJob } from "@/services/alerts";

export const maxDuration = 300;

const digest = (value: string) => createHash("sha256").update(value).digest();

function authorised(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  // hashing first gives equal lengths, so the comparison is constant-time
  return timingSafeEqual(
    digest(request.headers.get("authorization") ?? ""),
    digest(`Bearer ${secret}`),
  );
}

export async function GET(request: Request) {
  if (!authorised(request)) return Response.json({ error: "Unauthorized" }, { status: 401 });

  await removeExpiredAttempts();
  const live = await db()
    .select({ id: pharmacies.id })
    .from(pharmacies)
    .where(eq(pharmacies.isDemo, false));

  const totals = { pharmacies: live.length, created: 0, resolved: 0, emailed: 0, failed: 0 };
  for (const { id } of live) {
    try {
      const result = await runAlertJob(id);
      totals.created += result.created;
      totals.resolved += result.resolved;
      totals.emailed += result.emailed;
    } catch (err) {
      totals.failed++;
      console.error(`Daily job failed for pharmacy ${id}:`, reason(err));
    }
  }

  return Response.json(totals, { status: totals.failed ? 500 : 200 });
}
