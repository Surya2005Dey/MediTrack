import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { jwtVerify, SignJWT } from "jose";
import { connectDb } from "@/lib/db";
import { Pharmacy, User, type Role } from "@/models";

const COOKIE = "mt_session";
const MAX_AGE = 60 * 60 * 24 * 7;

function secret() {
  const value = process.env.AUTH_SECRET;
  if (!value || value.length < 32) throw new Error("AUTH_SECRET must be set (32+ characters)");
  return new TextEncoder().encode(value);
}

export async function createSession(userId: string, version = 0) {
  const token = await new SignJWT({ v: version })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(secret());

  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function destroySession() {
  (await cookies()).delete(COOKIE);
}

/** Plain, serialisable identity. pharmacyId is the ONLY trusted tenant id. */
export interface CurrentUser {
  userId: string;
  pharmacyId: string;
  name: string;
  email: string;
  role: Role;
  pharmacy: {
    name: string;
    currency: string;
    timezone: string;
    expiryAlertDays: number;
    coverDays: number;
    isDemo: boolean;
  };
}

export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;

  let userId: string;
  let version: unknown;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ["HS256"] });
    if (!payload.sub) return null;
    userId = payload.sub;
    version = payload.v;
  } catch {
    return null;
  }

  await connectDb();
  // re-read on every request so a disabled staff account loses access immediately
  const user = await User.findById(userId).lean();
  if (!user || !user.active || version !== (user.sessionVersion ?? 0)) return null;
  const pharmacy = await Pharmacy.findById(user.pharmacyId).lean();
  if (!pharmacy) return null;

  return {
    userId: String(user._id),
    pharmacyId: String(user.pharmacyId),
    name: user.name,
    email: user.email,
    role: user.role,
    pharmacy: {
      name: pharmacy.name,
      currency: pharmacy.currency,
      timezone: pharmacy.timezone,
      expiryAlertDays: pharmacy.expiryAlertDays,
      coverDays: pharmacy.coverDays,
      isDemo: pharmacy.isDemo,
    },
  };
});

export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireOwner(): Promise<CurrentUser> {
  const user = await requireUser();
  if (user.role !== "owner") redirect("/dashboard");
  return user;
}
