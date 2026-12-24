/*
 * Stand-ins for the parts of the Next.js runtime that only exist inside a request.
 * Import this file BEFORE any server action or route. Database and auth code stay real.
 */
import { vi } from "vitest";

const runtime = vi.hoisted(() => {
  class Redirect extends Error {
    constructor(public url: string) {
      super(`redirect:${url}`);
    }
  }
  return {
    Redirect,
    cookies: new Map<string, { value: string; options?: Record<string, unknown> }>(),
    revalidated: [] as unknown[][],
    requestHeaders: new Map<string, string>(),
    deferred: [] as Promise<unknown>[],
  };
});

// a build-time marker package, it has no behaviour to keep
vi.mock("server-only", () => ({}));

vi.mock("next/headers", () => ({
  headers: async () => ({ get: (name: string) => runtime.requestHeaders.get(name) ?? null }),
  cookies: async () => ({
    get: (name: string) => {
      const cookie = runtime.cookies.get(name);
      return cookie && { name, value: cookie.value };
    },
    set: (name: string, value: string, options?: Record<string, unknown>) => {
      runtime.cookies.set(name, { value, options });
    },
    delete: (name: string) => {
      runtime.cookies.delete(name);
    },
  }),
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new runtime.Redirect(url);
  },
}));

vi.mock("next/server", () => ({
  after: (task: () => unknown) => {
    runtime.deferred.push(Promise.resolve().then(task));
  },
}));

vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => {
    runtime.revalidated.push(args);
  },
}));

// made-up values; email stays off unless a test turns it on with a fake fetch
process.env.AUTH_SECRET = "test-only-auth-secret-not-used-anywhere-else";
delete process.env.RESEND_API_KEY;
delete process.env.MAIL_FROM;
delete process.env.CRON_SECRET;
delete process.env.ENABLE_DEMO;
delete process.env.CLIENT_IP_HEADER;
delete process.env.VERCEL;
globalThis.fetch = async (input) => {
  throw new Error(`Tests must not use the network: ${String(input)}`);
};

export const { Redirect, cookies: cookieJar, revalidated, requestHeaders } = runtime;

/** Waits for work that an action left to run after its reply. */
export const flushAfter = () => Promise.all(runtime.deferred.splice(0));
