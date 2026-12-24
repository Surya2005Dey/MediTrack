import { headers } from "next/headers";

/**
 * The visitor's address, only when it can be trusted: a header that the host itself sets and
 * overwrites. Anything else could be typed in by the visitor, so it is ignored.
 */
export async function clientIp(): Promise<string | null> {
  const name = process.env.CLIENT_IP_HEADER || (process.env.VERCEL ? "x-forwarded-for" : "");
  if (!name) return null;
  return (await headers()).get(name)?.split(",")[0].trim() || null;
}
