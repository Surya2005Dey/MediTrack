/* GET /api/reports/[type] */
import "./next-runtime";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import ReportPage from "@/app/(app)/reports/[type]/page";
import { GET } from "@/app/api/reports/[type]/route";
import { eq, sql } from "drizzle-orm";
import { sales, users } from "@/db/schema";
import { db } from "@/lib/db";
import { REPORTS, type ReportType } from "@/services/reports";
import { adjustStock, createSale, receiveStock } from "@/services/stock";
import { makeTenant, redirectOf, signInAs, signOut, type Tenant } from "./app-helpers";
import {
  batchId,
  dateIn,
  expireBatch,
  line,
  makeMedicine,
  makeSupplier,
  setupDb,
  teardownDb,
} from "./helpers";

const TYPES = Object.keys(REPORTS) as ReportType[];
let a: Tenant;
let b: Tenant;

/** One of everything, so that every report has rows. */
async function trading(label: string) {
  const tenant = await makeTenant(label);
  const med = await makeMedicine(tenant, `${label}med`, 500);
  const supplierId = await makeSupplier(tenant, `${label}supply`);
  await receiveStock(tenant, {
    supplierId,
    invoiceNo: `${label}-INV`,
    lines: [line(med, `${label}1`, 20, 100), line(med, `${label}X`, 2, 10)],
  });
  await expireBatch(tenant, `${label}X`.toUpperCase(), 3);
  await createSale(tenant, { customerName: `${label}buyer`, lines: [{ medicineId: med, quantity: 5 }] });
  await adjustStock(tenant, {
    batchId: await batchId(tenant, `${label}1`.toUpperCase()),
    quantity: 2,
    reason: "damaged",
    note: `${label}note`,
  });
  return tenant;
}

beforeAll(async () => {
  await setupDb();
  a = await trading("Alpha");
  b = await trading("Beta");
});
afterAll(teardownDb);
beforeEach(async () => {
  await signInAs(a.owner);
});

const get = (type: string, query: Record<string, string> = {}) =>
  GET(new Request(`http://localhost/api/reports/${type}?${new URLSearchParams(query)}`), {
    params: Promise.resolve({ type }),
  });

function parseCsv(text: string): string[][] {
  const rows: string[][] = [[""]];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const row = rows[rows.length - 1];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') row[row.length - 1] += text[++i];
      else if (ch === '"') quoted = false;
      else row[row.length - 1] += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") row.push("");
    else if (ch === "\n") rows.push([""]);
    else if (ch !== "\r") row[row.length - 1] += ch;
  }
  if (rows[rows.length - 1].join("") === "") rows.pop();
  return rows;
}

async function csv(type: ReportType, query: Record<string, string> = {}) {
  const res = await get(type, query);
  expect(res.status).toBe(200);
  const bytes = new Uint8Array(await res.arrayBuffer());
  expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]); // Excel needs the mark
  const [header, ...rows] = parseCsv(new TextDecoder().decode(bytes));
  return rows.map((row) => Object.fromEntries(header.map((h, i) => [h, row[i]])));
}

const pdfOf = async (res: Response) => Buffer.from(await res.arrayBuffer()).toString("latin1");

describe("who may download", () => {
  const cases = TYPES.flatMap((type) => [
    [type, "csv"],
    [type, "pdf"],
  ]);

  it.each(cases)("%s as %s: 401 signed out, 403 staff", async (type, format) => {
    signOut();
    const anonymous = await get(type, { format });
    expect(anonymous.status).toBe(401);
    expect(await anonymous.json()).toEqual({ error: "Sign in to download reports." });

    await signInAs(a.staff);
    const staff = await get(type, { format });
    expect(staff.status).toBe(403);
    expect(await staff.json()).toEqual({ error: "Only the owner can download reports." });
    expect(staff.headers.get("content-disposition")).toBeNull();
  });

  it("answers 401 to an owner who has been disabled or had the password reset", async () => {
    const other = await makeTenant("Cut");
    await signInAs(other.owner);
    expect((await get("stock")).status).toBe(200);
    const own = eq(users.id, other.owner.id);
    await db().update(users).set({ sessionVersion: sql`${users.sessionVersion} + 1` }).where(own);
    expect((await get("stock")).status).toBe(401);
    await signInAs(other.owner);
    await db().update(users).set({ active: false }).where(own);
    expect((await get("stock")).status).toBe(401);
  });
});

describe("viewing a report on the page", () => {
  const view = async (type: string, query: Record<string, string> = {}) =>
    renderToStaticMarkup(
      await ReportPage({ params: Promise.resolve({ type }), searchParams: Promise.resolve(query) }),
    );

  it.each(TYPES)("%s: shows the same rows as the download, to the owner only", async (type) => {
    const html = await view(type, { pharmacyId: b.pharmacyId });
    expect(html).toContain("Alphamed");
    expect(html).not.toContain("Beta");
    expect(html.split("<tbody>")[1].match(/<tr/g)).toHaveLength((await csv(type)).length);

    await signInAs(a.staff);
    expect(await redirectOf(view(type))).toBe("/dashboard");
    signOut();
    expect(await redirectOf(view(type))).toBe("/login");
  });

  it("explains a wrong range and shows no table", async () => {
    const html = await view("sales", { from: "2025-03-02", to: "2025-03-01" });
    expect(html).toContain("after the end date");
    expect(html).not.toContain("<table");
  });

  it("says so when there is nothing to show", async () => {
    await signInAs((await makeTenant("Bare")).owner);
    expect(await view("sales")).toContain("Nothing in this report");
  });
});

describe("every report in both formats", () => {
  const today = () => dateIn(0);
  const period = (type: ReportType) =>
    REPORTS[type].ranged ? `${dateIn(-29)}_to_${today()}` : today();

  it.each(TYPES)("%s: CSV download", async (type) => {
    const res = await get(type); // csv is the default
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("content-disposition")).toBe(
      `attachment; filename="meditrack-${type}-${period(type)}.csv"`,
    );
    const text = await res.text();
    expect(parseCsv(text).length).toBeGreaterThan(1);
    expect(text).toContain("Alphamed");
    expect(text).not.toContain("Beta");
  });

  it.each(TYPES)("%s: PDF download", async (type) => {
    const res = await get(type, { format: "pdf" });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("content-disposition")).toBe(
      `attachment; filename="meditrack-${type}-${period(type)}.pdf"`,
    );
    const pdf = await pdfOf(res);
    expect(pdf.startsWith("%PDF-")).toBe(true);
    expect(pdf.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(pdf).toContain(REPORTS[type].title);
    expect(pdf).toContain("Alpha Pharmacy");
    expect(pdf).toContain("Alphamed");
    expect(pdf).not.toContain("Beta");
  });

  it.each(TYPES)("%s: a pharmacy with no data still gets a file", async (type) => {
    const quiet = await makeTenant("Quiet");
    await signInAs(quiet.owner);
    const sheet = await get(type);
    expect(sheet.status).toBe(200);
    expect(parseCsv(await sheet.text())).toHaveLength(1);
    const pdf = await get(type, { format: "pdf" });
    expect(await pdfOf(pdf)).toContain("No records for this report.");
  });

  it.each(TYPES)("%s: ids in the query string cannot reach another pharmacy", async (type) => {
    const text = await (await get(type, { pharmacyId: b.pharmacyId })).text();
    expect(text).toContain("Alphamed");
    expect(text).not.toContain("Beta");
  });
});

describe("contents", () => {
  it("stock: batches with money as plain decimals", async () => {
    const rows = await csv("stock");
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.Batch === "ALPHA1")).toMatchObject({
      Qty: "93",
      "Cost price (INR)": "1",
      "Sell price (INR)": "1.5",
      "Value at cost (INR)": "93",
      Status: "Sellable",
    });
    expect(rows.find((r) => r.Batch === "ALPHAX")).toMatchObject({ Status: "Expired" });
  });

  it("expiry: expired first, with the supplier", async () => {
    const rows = await csv("expiry");
    expect(rows.map((r) => [r.Batch, r.Supplier])).toEqual([
      ["ALPHAX", "Alphasupply"],
      ["ALPHA1", "Alphasupply"],
    ]);
    expect(rows[0]).toMatchObject({ Status: "Expired", "Return by": "" });
  });

  it("low-stock: the medicine under its reorder level", async () => {
    const [row, ...rest] = await csv("low-stock");
    expect(rest).toHaveLength(0);
    expect(row).toMatchObject({ Medicine: "Alphamed", "In stock": "93", Usable: "15" });
  });

  it("sales: amount, cost and margin", async () => {
    const [row] = await csv("sales");
    expect(row).toMatchObject({
      Date: dateIn(0),
      Bill: "1",
      Batch: "ALPHA1",
      Qty: "5",
      "Amount (INR)": "7.5",
      "Cost (INR)": "5",
      "Margin (INR)": "2.5",
      Customer: "Alphabuyer",
    });
  });

  it("purchases: one row per line received", async () => {
    const rows = await csv("purchases");
    expect(rows.map((r) => [r.Invoice, r.Supplier, r.Batch, r["Total (INR)"]])).toEqual([
      ["Alpha-INV", "Alphasupply", "ALPHA1", "100"],
      ["Alpha-INV", "Alphasupply", "ALPHAX", "10"],
    ]);
  });

  it("losses: the write-off with its reason and note", async () => {
    const rows = await csv("losses");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      Reason: "Damaged",
      Qty: "2",
      "Value at cost (INR)": "2",
      Note: "Alphanote",
    });
  });

  it("disarms spreadsheet formulas typed into free text", async () => {
    const tenant = await makeTenant("Formula");
    const med = await makeMedicine(tenant, "=2+3");
    await receiveStock(tenant, { lines: [line(med, "F1", 100, 5)] });
    await createSale(tenant, {
      customerName: '@SUM(1,"x")',
      lines: [{ medicineId: med, quantity: 1 }],
    });
    await signInAs(tenant.owner);
    const [row] = await csv("sales");
    expect(row.Medicine).toBe("'=2+3");
    expect(row.Customer).toBe(`'@SUM(1,"x")`);
  });
});

describe("date range", () => {
  it("uses the pharmacy's calendar day, not UTC", async () => {
    const tenant = await makeTenant("Zone"); // Asia/Kolkata, +05:30
    const med = await makeMedicine(tenant, "Zonemed");
    await receiveStock(tenant, { lines: [line(med, "Z1", 100, 10)] });
    const times = [
      "2025-01-09T18:29:59Z", // 9 Jan 23:59 local
      "2025-01-09T18:30:00Z", // 10 Jan 00:00
      "2025-01-10T18:29:59Z", // 10 Jan 23:59
      "2025-01-10T18:30:00Z", // 11 Jan 00:00
    ];
    for (const at of times) {
      const { saleId } = await createSale(tenant, { lines: [{ medicineId: med, quantity: 1 }] });
      await db().update(sales).set({ createdAt: new Date(at) }).where(eq(sales.id, saleId));
    }
    await signInAs(tenant.owner);
    const rows = await csv("sales", { from: "2025-01-10", to: "2025-01-10" });
    expect(rows.map((r) => [r.Bill, r.Date])).toEqual([
      ["2", "2025-01-10"],
      ["3", "2025-01-10"],
    ]);
    const res = await get("sales", { from: "2025-01-10", to: "2025-01-10" });
    expect(res.headers.get("content-disposition")).toContain(
      "meditrack-sales-2025-01-10_to_2025-01-10.csv",
    );
  });

  const ranged = TYPES.filter((t) => REPORTS[t].ranged);
  const bad: [string, Record<string, string>, RegExp][] = [
    ["text", { from: "yesterday" }, /yyyy-mm-dd/],
    ["a day that does not exist", { from: "2025-02-30", to: "2025-03-05" }, /yyyy-mm-dd/],
    ["a month that does not exist", { from: "2025-13-01" }, /yyyy-mm-dd/],
    ["a header injection attempt", { to: '2025-01-01"\r\nX: 1' }, /yyyy-mm-dd/],
    ["start after end", { from: "2025-03-02", to: "2025-03-01" }, /after the end date/],
    ["more than a year", { from: "2023-01-01", to: "2025-01-01" }, /one year or less/],
  ];

  it.each(ranged.flatMap((type) => bad.map((c) => [type, ...c] as const)))(
    "%s refuses %s",
    async (type, _label, query, message) => {
      for (const format of ["csv", "pdf"]) {
        const res = await get(type, { ...query, format });
        expect(res.status).toBe(400);
        expect((await res.json()).error).toMatch(message);
      }
    },
  );

  it.each(TYPES.filter((t) => !REPORTS[t].ranged))("%s ignores the range", async (type) => {
    const res = await get(type, { from: "rubbish", to: '"\r\n' });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toBe(
      `attachment; filename="meditrack-${type}-${dateIn(0)}.csv"`,
    );
  });
});

describe("unknown report or format", () => {
  it.each(["nope", "STOCK", "__proto__", "constructor", "toString", "../stock"])(
    "404 for type %s",
    async (type) => {
      const res = await get(type);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "Unknown report." });
    },
  );

  it.each(["xlsx", "PDF", ""])("400 for format '%s'", async (format) => {
    const res = await get("stock", { format });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Format must be csv or pdf." });
  });
});
