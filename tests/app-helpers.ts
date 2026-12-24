/* Fixtures for server action and route tests. */
import { cookieJar, Redirect } from "./next-runtime";
import bcrypt from "bcryptjs";
import { getTableName, is, sql } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import * as schema from "@/db/schema";
import { pharmacies, users, type Role } from "@/db/schema";
import { createSession, getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import type { Ctx } from "@/services/stock";
import { userById } from "./helpers";

export const COOKIE = "mt_session";
export const PASSWORD = "test-password-1";

export interface Account {
  id: string;
  email: string;
  name: string;
}

export interface Tenant extends Ctx {
  owner: Account;
  staff: Account;
}

let sequence = 0;
export const uniqueEmail = (label = "user") => `${label}-${++sequence}-${Date.now()}@example.test`;

let cheapHash: Promise<string> | undefined;

export async function makeUser(
  pharmacyId: string,
  role: Role,
  name: string,
  extra: Partial<typeof users.$inferInsert> = {},
): Promise<Account> {
  // low cost factor keeps the tests quick; the code under test only compares against it
  cheapHash ??= bcrypt.hash(PASSWORD, 4);
  const email = uniqueEmail(role);
  const [user] = await db()
    .insert(users)
    .values({ pharmacyId, name, email, role, passwordHash: await cheapHash, ...extra })
    .returning();
  return { id: user.id, email, name };
}

/** A pharmacy with one owner and one staff member. Can be used as a service Ctx. */
export async function makeTenant(
  label: string,
  extra: Partial<typeof pharmacies.$inferInsert> = {},
) {
  const [pharmacy] = await db()
    .insert(pharmacies)
    .values({ name: `${label} Pharmacy`, ...extra })
    .returning();
  const pharmacyId = pharmacy.id;
  const owner = await makeUser(pharmacyId, "owner", `${label} Owner`);
  const staff = await makeUser(pharmacyId, "staff", `${label} Staff`);
  return { pharmacyId, userId: owner.id, userName: owner.name, owner, staff } satisfies Tenant;
}

export function signOut() {
  cookieJar.clear();
}

/** Start a fresh browser signed in as this account. Returns the session token. */
export async function signInAs(account: Account) {
  signOut();
  const user = await userById(account.id);
  await createSession(account.id, user?.sessionVersion ?? 0);
  return sessionToken()!;
}

export const sessionToken = () => cookieJar.get(COOKIE)?.value;

/** Put a saved token back, as if another browser made the next request. */
export function restoreToken(token: string) {
  cookieJar.set(COOKIE, { value: token });
}

export async function currentUserFor(token: string) {
  restoreToken(token);
  return getCurrentUser();
}

export function form(fields: Record<string, string | number>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.append(key, String(value));
  return data;
}

/** The URL an action redirected to. Fails the test if it returned normally. */
export async function redirectOf(pending: Promise<unknown>): Promise<string> {
  try {
    const result = await pending;
    throw new Error(`Expected a redirect, got ${JSON.stringify(result)}`);
  } catch (err) {
    if (err instanceof Redirect) return err.url;
    throw err;
  }
}

const tableNames = Object.values(schema)
  .filter((value) => is(value, PgTable))
  .map((table) => getTableName(table as PgTable))
  .sort();

/** Everything stored, to prove that a refused request changed nothing. */
export async function snapshot() {
  // attempt counters change on refused requests too, and are not anyone's data
  const entries = await Promise.all(
    tableNames.filter((name) => name !== "throttles").map(async (name) => {
      const { rows } = await db().execute<{ row: string }>(
        sql`select to_jsonb(t)::text as row from ${sql.identifier(name)} t order by 1`,
      );
      return [name, rows.map((r) => r.row)];
    }),
  );
  return JSON.stringify(Object.fromEntries(entries));
}
