import { createHash, timingSafeEqual } from "node:crypto";
import { connectDb } from "@/lib/db";
import { Pharmacy } from "@/models";
import { runAlertJob } from "@/services/alerts";

export const maxDuration = 60;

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

  await connectDb();
  const pharmacies = await Pharmacy.find({ isDemo: { $ne: true } })
    .select("_id")
    .lean();

  const totals = { pharmacies: pharmacies.length, created: 0, resolved: 0, emailed: 0, failed: 0 };
  for (const { _id } of pharmacies) {
    try {
      const result = await runAlertJob(String(_id));
      totals.created += result.created;
      totals.resolved += result.resolved;
      totals.emailed += result.emailed;
    } catch (err) {
      totals.failed++;
      console.error(`Daily job failed for pharmacy ${_id}`, err);
    }
  }

  return Response.json(totals, { status: totals.failed ? 500 : 200 });
}
