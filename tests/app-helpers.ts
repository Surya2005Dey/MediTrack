/* Fixtures for server action and route tests. */
import { cookieJar, Redirect } from "./next-runtime";
import bcrypt from "bcryptjs";
import { createSession, getCurrentUser } from "@/lib/auth";
import { allModels, Pharmacy, User, type Role } from "@/models";
import type { Ctx } from "@/services/stock";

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
  extra: Record<string, unknown> = {},
): Promise<Account> {
  // low cost factor keeps the tests quick; the code under test only compares against it
  cheapHash ??= bcrypt.hash(PASSWORD, 4);
  const email = uniqueEmail(role);
  const user = await User.create({
    pharmacyId,
    name,
    email,
    role,
    passwordHash: await cheapHash,
    ...extra,
  });
  return { id: String(user._id), email, name };
}

/** A pharmacy with one owner and one staff member. Can be used as a service Ctx. */
export async function makeTenant(label: string, extra: Record<string, unknown> = {}) {
  const pharmacy = await Pharmacy.create({ name: `${label} Pharmacy`, ...extra });
  const pharmacyId = String(pharmacy._id);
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
  const user = await User.findById(account.id).lean();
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

/** Everything stored, to prove that a refused request changed nothing. */
export async function snapshot() {
  const entries = await Promise.all(
    allModels.map(async (model) => [
      model.modelName,
      await model.collection.find({}).sort({ _id: 1 }).toArray(),
    ]),
  );
  return JSON.stringify(Object.fromEntries(entries));
}
