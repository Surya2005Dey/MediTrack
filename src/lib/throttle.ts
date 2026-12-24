import { createHash } from "node:crypto";
import { eq, lt, sql } from "drizzle-orm";
import { throttles } from "@/db/schema";
import { db } from "@/lib/db";

/** Names a limit without storing the email address it is about. */
export const throttleKey = (scope: string, value = "") =>
  `${scope}:${createHash("sha256").update(value).digest("hex")}`;

/**
 * Counts one attempt and says whether it is still within the limit. The count lives in the
 * database, so it holds across every server running the app, and it is one atomic statement, so
 * attempts sent together cannot all read the same old number.
 */
export async function takeAttempt(key: string, limit: number, windowMs: number): Promise<boolean> {
  const now = Date.now();
  const live = sql`${throttles.expiresAt} > ${new Date(now).toISOString()}::timestamptz`;
  const [entry] = await db()
    .insert(throttles)
    .values({ id: key, count: 1, expiresAt: new Date(now + windowMs) })
    .onConflictDoUpdate({
      target: throttles.id,
      set: {
        count: sql`case when ${live} then ${throttles.count} + 1 else 1 end`,
        expiresAt: sql`case when ${live} then ${throttles.expiresAt} else excluded.expires_at end`,
      },
    })
    .returning({ count: throttles.count });
  return entry.count <= limit;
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
  await db().delete(throttles).where(eq(throttles.id, key));
}

/** Housekeeping for the daily job: finished windows are of no more use. */
export async function removeExpiredAttempts() {
  await db().delete(throttles).where(lt(throttles.expiresAt, new Date()));
}
