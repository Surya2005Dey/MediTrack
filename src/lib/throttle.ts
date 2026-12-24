import { createHash } from "node:crypto";
import { connectDb } from "@/lib/db";
import { Throttle } from "@/models";

/** Names a limit without storing the email address it is about. */
export const throttleKey = (scope: string, value = "") =>
  `${scope}:${createHash("sha256").update(value).digest("hex")}`;

/**
 * Counts one attempt and says whether it is still within the limit. The count lives in the
 * database, so it holds across every server running the app, and it is one atomic update, so
 * attempts sent together cannot all read the same old number.
 */
export async function takeAttempt(key: string, limit: number, windowMs: number): Promise<boolean> {
  await connectDb();
  const now = new Date(Date.now());
  const live = { $gt: ["$expiresAt", now] };
  const count = () =>
    Throttle.findOneAndUpdate(
      { _id: key },
      [
        {
          $set: {
            count: { $cond: [live, { $add: ["$count", 1] }, 1] },
            expiresAt: { $cond: [live, "$expiresAt", new Date(now.getTime() + windowMs)] },
          },
        },
      ],
      { upsert: true, returnDocument: "after", updatePipeline: true },
    ).lean();

  // two first attempts can both try to create the record: the loser simply counts again
  const entry = await count().catch((err) => {
    if (err?.code !== 11000) throw err;
    return count();
  });
  return entry!.count <= limit;
}

/** A name and how many attempts it allows. */
export type Limit = [key: string, max: number];

/**
 * Counts against each limit in turn and stops at the first one that is full, so a blocked
 * caller does not go on using up the limits listed after it. Put the narrowest first.
 */
export async function withinLimits(limits: Limit[], windowMs: number): Promise<boolean> {
  for (const [key, max] of limits) if (!(await takeAttempt(key, max, windowMs))) return false;
  return true;
}

export async function clearAttempts(key: string) {
  await Throttle.deleteOne({ _id: key });
}
