/* Alert actions and the daily job route. Email goes to a fake fetch, never to the network. */
import "./next-runtime";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { checkNow, markAllRead, markRead } from "@/app/(app)/alerts/actions";
import { GET } from "@/app/api/cron/daily/route";
import { and, eq } from "drizzle-orm";
import { batches, notifications, pharmacies } from "@/db/schema";
import { db } from "@/lib/db";
import { form, makeTenant, makeUser, signInAs, signOut, snapshot, type Tenant } from "./app-helpers";
import {
  count,
  expireBatch,
  line,
  makeMedicine,
  setupDb,
  stockUp,
  teardownDb,
} from "./helpers";

beforeAll(setupDb);
afterAll(teardownDb);

/** A pharmacy with one expired batch and one out-of-stock medicine. */
async function troubled(label: string, extra: Partial<typeof pharmacies.$inferInsert> = {}) {
  const tenant = await makeTenant(label, extra);
  const med = await makeMedicine(tenant, `${label} syrup`);
  await makeMedicine(tenant, `${label} tablets`, 10);
  await stockUp(tenant, line(med, "OLD", 5, 8));
  await expireBatch(tenant, "OLD", 2);
  return tenant;
}

const alertsOf = (t: Tenant) =>
  db().select().from(notifications).where(eq(notifications.pharmacyId, t.pharmacyId));
const marked = (t: Tenant, read: boolean) =>
  count(notifications, and(eq(notifications.pharmacyId, t.pharmacyId), eq(notifications.read, read)));

describe("alert actions", () => {
  let a: Tenant;
  let b: Tenant;
  beforeEach(async () => {
    a = await troubled("A");
    b = await troubled("B");
    await signInAs(a.staff);
  });

  it("checkNow raises alerts for the caller's pharmacy only", async () => {
    const first = await checkNow();
    const count = (await alertsOf(a)).length;
    expect(count).toBeGreaterThan(0);
    expect(first).toEqual({ ok: true, message: `Checked. ${count} new, ${count} active in total.` });
    expect((await checkNow()).message).toBe(`Checked. 0 new, ${count} active in total.`);
    expect(await alertsOf(b)).toHaveLength(0);
    // staff can read these, so no money
    for (const alert of await alertsOf(a)) expect(`${alert.title} ${alert.body}`).not.toMatch(/₹|Rs\./);
  });

  it("checkNow says so when nothing is wrong", async () => {
    const quiet = await makeTenant("Quiet");
    await signInAs(quiet.owner);
    expect(await checkNow()).toEqual({ ok: true, message: "Checked. Nothing needs attention." });
  });

  it("markRead and markAllRead stay inside the caller's pharmacy", async () => {
    await checkNow();
    await signInAs(b.owner);
    await checkNow();
    await signInAs(a.staff);
    const [mine] = await alertsOf(a);
    const [theirs] = await alertsOf(b);

    const before = await snapshot();
    await markRead(form({ id: theirs.id }));
    await markRead(form({ id: "not-an-id" }));
    await markRead(new FormData());
    expect(await snapshot()).toBe(before);

    await markRead(form({ id: mine.id }));
    expect((await alertsOf(a)).find((n) => n.id === mine.id)?.read).toBe(true);
    expect(await marked(a, true)).toBe(1);

    await markAllRead();
    expect(await marked(a, false)).toBe(0);
    expect(await marked(b, true)).toBe(0);
  });
});

describe("GET /api/cron/daily", () => {
  const SECRET = "test-cron-secret-made-up";
  const run = (authorization?: string) =>
    GET(
      new Request("http://localhost/api/cron/daily", {
        headers: authorization === undefined ? {} : { authorization },
      }),
    );
  const realFetch = globalThis.fetch;
  let mails: { url: string; to: string[]; subject: string; text: string }[] = [];
  let mailStatus = 200;

  beforeEach(async () => {
    await setupDb();
    signOut();
    process.env.CRON_SECRET = SECRET;
    mails = [];
    mailStatus = 200;
    globalThis.fetch = async (url, init) => {
      mails.push({ url: String(url), ...JSON.parse(String(init!.body)) });
      return new Response("{}", { status: mailStatus });
    };
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    delete process.env.CRON_SECRET;
    delete process.env.RESEND_API_KEY;
    delete process.env.MAIL_FROM;
    vi.restoreAllMocks();
  });
  const mailOn = () => {
    process.env.RESEND_API_KEY = "test-key-not-real";
    process.env.MAIL_FROM = "alerts@example.test";
  };

  it.each([
    ["no header", undefined],
    ["a wrong secret", "Bearer wrong"],
    ["the secret without Bearer", SECRET],
    ["a longer value", `Bearer ${SECRET}x`],
  ])("answers 401 to %s and does nothing", async (_label, header) => {
    await troubled("A");
    const res = await run(header);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
    expect(await count(notifications)).toBe(0);
  });

  it("is closed when CRON_SECRET is not set", async () => {
    delete process.env.CRON_SECRET;
    for (const header of [undefined, "Bearer undefined", "Bearer "])
      expect((await run(header)).status).toBe(401);
  });

  it("checks every real pharmacy, skips demos, and clears solved alerts", async () => {
    const a = await troubled("A");
    const demo = await troubled("Demo", { isDemo: true });
    await troubled("B");

    const res = await run(`Bearer ${SECRET}`);
    expect(res.status).toBe(200);
    const totals = await res.json();
    expect(totals).toMatchObject({ pharmacies: 2, resolved: 0, emailed: 0, failed: 0 });
    expect(totals.created).toBe(await count(notifications));
    expect(await alertsOf(demo)).toHaveLength(0);
    expect(mails).toHaveLength(0);

    await db().update(batches).set({ quantity: 0 }).where(eq(batches.pharmacyId, a.pharmacyId));
    const again = await (await run(`Bearer ${SECRET}`)).json();
    expect(again.resolved).toBeGreaterThan(0);
  });

  it("emails only the active owners, once per new alert", async () => {
    mailOn();
    const a = await troubled("A");
    const second = await makeUser(a.pharmacyId, "owner", "Second");
    await makeUser(a.pharmacyId, "owner", "Disabled", { active: false });

    const totals = await (await run(`Bearer ${SECRET}`)).json();
    expect(totals.emailed).toBe(2);
    expect(mails.map((m) => m.to).flat().sort()).toEqual([a.owner.email, second.email].sort());
    expect(mails[0].url).toBe("https://api.resend.com/emails");
    expect(mails[0].subject).toBe(`MediTrack: ${totals.created} new alerts`);
    // only counts: nothing a user typed may travel in an email
    expect(mails[0].text).toContain("Expired stock still on the shelf: 1");
    expect(mails[0].text).not.toContain("syrup");

    expect((await (await run(`Bearer ${SECRET}`)).json()).emailed).toBe(0);
    expect(mails).toHaveLength(2);
  });

  it("keeps an alert read when the next check rewrites it", async () => {
    const a = await troubled("A");
    await run(`Bearer ${SECRET}`);
    await db().update(notifications).set({ read: true, title: "old wording" });
    const totals = await (await run(`Bearer ${SECRET}`)).json();
    expect(totals.created).toBe(0);
    for (const alert of await alertsOf(a)) {
      expect(alert.read).toBe(true);
      expect(alert.title).not.toBe("old wording");
    }
  });

  it("still succeeds when the mail provider refuses", async () => {
    mailOn();
    mailStatus = 500;
    vi.spyOn(console, "error").mockImplementation(() => {});
    await troubled("A");
    const res = await run(`Bearer ${SECRET}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ emailed: 0, failed: 0 });
  });

  it("reports 500 when one pharmacy fails, and still does the others", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await db().insert(pharmacies).values({ name: "Broken", timezone: "Not/AZone" });
    const good = await troubled("Good");
    const res = await run(`Bearer ${SECRET}`);
    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({ pharmacies: 2, failed: 1 });
    expect((await alertsOf(good)).length).toBeGreaterThan(0);
  });
});
