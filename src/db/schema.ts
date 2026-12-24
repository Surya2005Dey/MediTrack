/*
 * The database tables.
 *
 * Rules for every query:
 *  - every table except pharmacies (and sign-in by email on users) MUST be filtered by pharmacyId
 *  - money is stored as whole minor units (paise / cents)
 *
 * The foreign keys carry pharmacy_id as well as the row id, so the database itself refuses a
 * record that points into another pharmacy.
 *
 * After changing this file run `npm run db:generate` to write the matching migration.
 */
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const userRole = pgEnum("user_role", ["owner", "staff"]);
export const adjustmentReason = pgEnum("adjustment_reason", [
  "supplier_return",
  "expired",
  "damaged",
  "count_correction",
]);
export const notificationType = pgEnum("notification_type", [
  "expired",
  "expiring",
  "at_risk",
  "low_stock",
  "return_window",
]);

const id = () => uuid("id").primaryKey().defaultRandom();
const instant = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });
// the clock, not the transaction start, so rows written together keep their order
const createdAt = () => instant("created_at").notNull().default(sql`clock_timestamp()`);
const money = (name: string) => bigint(name, { mode: "number" }).notNull();
/** A calendar date, read as a Date at UTC midnight. */
const day = (name: string) => date(name, { mode: "date" });
const tenant = () =>
  uuid("pharmacy_id")
    .notNull()
    .references(() => pharmacies.id, { onDelete: "cascade" });

export const pharmacies = pgTable("pharmacies", {
  id: id(),
  name: text("name").notNull(),
  phone: text("phone"),
  address: text("address"),
  currency: text("currency").notNull().default("INR"),
  timezone: text("timezone").notNull().default("Asia/Kolkata"),
  expiryAlertDays: integer("expiry_alert_days").notNull().default(90),
  coverDays: integer("cover_days").notNull().default(30),
  billSeq: integer("bill_seq").notNull().default(0),
  isDemo: boolean("is_demo").notNull().default(false),
  createdAt: createdAt(),
});

export const users = pgTable(
  "users",
  {
    id: id(),
    pharmacyId: tenant(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    role: userRole("role").notNull(),
    active: boolean("active").notNull().default(true),
    /** bumped on password change, which signs out every older session */
    sessionVersion: integer("session_version").notNull().default(0),
    /** hash of the one emailed reset link that currently works, if any */
    resetTokenHash: text("reset_token_hash"),
    resetExpires: instant("reset_expires"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("users_email_key").on(t.email),
    check("users_email_lowercase", sql`${t.email} = lower(${t.email})`),
    index("users_pharmacy_idx").on(t.pharmacyId),
    index("users_reset_token_idx").on(t.resetTokenHash),
  ],
);

export const suppliers = pgTable(
  "suppliers",
  {
    id: id(),
    pharmacyId: tenant(),
    name: text("name").notNull(),
    contactPerson: text("contact_person"),
    phone: text("phone"),
    email: text("email"),
    leadTimeDays: integer("lead_time_days").notNull().default(3),
    returnWindowDays: integer("return_window_days").notNull().default(60),
    createdAt: createdAt(),
  },
  (t) => [
    unique("suppliers_tenant_id_key").on(t.pharmacyId, t.id),
    // unique ignoring case, even when two are added at the same moment
    uniqueIndex("suppliers_name_key").on(t.pharmacyId, sql`lower(${t.name})`),
    check("suppliers_days_positive", sql`${t.leadTimeDays} >= 0 and ${t.returnWindowDays} >= 0`),
  ],
);

export const medicines = pgTable(
  "medicines",
  {
    id: id(),
    pharmacyId: tenant(),
    name: text("name").notNull(),
    genericName: text("generic_name"),
    form: text("form").notNull().default("Tablet"),
    unit: text("unit").notNull().default("tablet"),
    shelf: text("shelf"),
    reorderLevel: integer("reorder_level").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    unique("medicines_tenant_id_key").on(t.pharmacyId, t.id),
    uniqueIndex("medicines_name_key").on(t.pharmacyId, sql`lower(${t.name})`),
    check("medicines_reorder_positive", sql`${t.reorderLevel} >= 0`),
  ],
);

export const batches = pgTable(
  "batches",
  {
    id: id(),
    pharmacyId: tenant(),
    medicineId: uuid("medicine_id").notNull(),
    supplierId: uuid("supplier_id"),
    batchNo: text("batch_no").notNull(),
    expiryDate: day("expiry_date").notNull(),
    quantity: integer("quantity").notNull(),
    costPrice: integer("cost_price").notNull(),
    sellPrice: integer("sell_price").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("batches_tenant_id_key").on(t.pharmacyId, t.id),
    unique("batches_number_key").on(t.pharmacyId, t.medicineId, t.batchNo),
    index("batches_expiry_idx").on(t.pharmacyId, t.medicineId, t.expiryDate),
    foreignKey({
      name: "batches_medicine_fk",
      columns: [t.pharmacyId, t.medicineId],
      foreignColumns: [medicines.pharmacyId, medicines.id],
    }),
    foreignKey({
      name: "batches_supplier_fk",
      columns: [t.pharmacyId, t.supplierId],
      foreignColumns: [suppliers.pharmacyId, suppliers.id],
    }),
    // the last line of defence against overselling
    check("batches_quantity_positive", sql`${t.quantity} >= 0`),
    check("batches_price_positive", sql`${t.costPrice} >= 0 and ${t.sellPrice} >= 0`),
  ],
);

export const purchases = pgTable(
  "purchases",
  {
    id: id(),
    pharmacyId: tenant(),
    supplierId: uuid("supplier_id"),
    supplierName: text("supplier_name"),
    invoiceNo: text("invoice_no"),
    totalCost: money("total_cost"),
    createdBy: uuid("created_by").notNull(),
    createdByName: text("created_by_name").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("purchases_tenant_id_key").on(t.pharmacyId, t.id),
    index("purchases_date_idx").on(t.pharmacyId, t.createdAt),
    foreignKey({
      name: "purchases_supplier_fk",
      columns: [t.pharmacyId, t.supplierId],
      foreignColumns: [suppliers.pharmacyId, suppliers.id],
    }),
  ],
);

export const sales = pgTable(
  "sales",
  {
    id: id(),
    pharmacyId: tenant(),
    billNo: integer("bill_no").notNull(),
    customerName: text("customer_name"),
    totalAmount: money("total_amount"),
    totalCost: money("total_cost"),
    createdBy: uuid("created_by").notNull(),
    createdByName: text("created_by_name").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("sales_tenant_id_key").on(t.pharmacyId, t.id),
    unique("sales_bill_key").on(t.pharmacyId, t.billNo),
    index("sales_date_idx").on(t.pharmacyId, t.createdAt),
  ],
);

/* A bill or delivery line is a snapshot: names and prices as they were on the day. */
const lineColumns = () => ({
  pharmacyId: tenant(),
  lineNo: integer("line_no").notNull(),
  medicineId: uuid("medicine_id").notNull(),
  batchId: uuid("batch_id").notNull(),
  medicineName: text("medicine_name").notNull(),
  batchNo: text("batch_no").notNull(),
  expiryDate: day("expiry_date").notNull(),
  quantity: integer("quantity").notNull(),
  costPrice: integer("cost_price").notNull(),
  sellPrice: integer("sell_price").notNull(),
});

export const saleLines = pgTable(
  "sale_lines",
  { saleId: uuid("sale_id").notNull(), ...lineColumns() },
  (t) => [
    primaryKey({ columns: [t.saleId, t.lineNo] }),
    index("sale_lines_medicine_idx").on(t.pharmacyId, t.medicineId),
    index("sale_lines_batch_idx").on(t.pharmacyId, t.batchNo),
    foreignKey({
      name: "sale_lines_sale_fk",
      columns: [t.pharmacyId, t.saleId],
      foreignColumns: [sales.pharmacyId, sales.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "sale_lines_medicine_fk",
      columns: [t.pharmacyId, t.medicineId],
      foreignColumns: [medicines.pharmacyId, medicines.id],
    }),
    foreignKey({
      name: "sale_lines_batch_fk",
      columns: [t.pharmacyId, t.batchId],
      foreignColumns: [batches.pharmacyId, batches.id],
    }),
    check("sale_lines_quantity_positive", sql`${t.quantity} > 0`),
  ],
);

export const purchaseLines = pgTable(
  "purchase_lines",
  { purchaseId: uuid("purchase_id").notNull(), ...lineColumns() },
  (t) => [
    primaryKey({ columns: [t.purchaseId, t.lineNo] }),
    index("purchase_lines_medicine_idx").on(t.pharmacyId, t.medicineId),
    index("purchase_lines_batch_idx").on(t.pharmacyId, t.batchNo),
    foreignKey({
      name: "purchase_lines_purchase_fk",
      columns: [t.pharmacyId, t.purchaseId],
      foreignColumns: [purchases.pharmacyId, purchases.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "purchase_lines_medicine_fk",
      columns: [t.pharmacyId, t.medicineId],
      foreignColumns: [medicines.pharmacyId, medicines.id],
    }),
    foreignKey({
      name: "purchase_lines_batch_fk",
      columns: [t.pharmacyId, t.batchId],
      foreignColumns: [batches.pharmacyId, batches.id],
    }),
    check("purchase_lines_quantity_positive", sql`${t.quantity} > 0`),
  ],
);

export const adjustments = pgTable(
  "adjustments",
  {
    id: id(),
    pharmacyId: tenant(),
    medicineId: uuid("medicine_id").notNull(),
    batchId: uuid("batch_id").notNull(),
    medicineName: text("medicine_name").notNull(),
    batchNo: text("batch_no").notNull(),
    reason: adjustmentReason("reason").notNull(),
    quantity: integer("quantity").notNull(),
    /** cost value of the units removed */
    value: money("value"),
    note: text("note"),
    createdBy: uuid("created_by").notNull(),
    createdByName: text("created_by_name").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("adjustments_date_idx").on(t.pharmacyId, t.createdAt),
    foreignKey({
      name: "adjustments_medicine_fk",
      columns: [t.pharmacyId, t.medicineId],
      foreignColumns: [medicines.pharmacyId, medicines.id],
    }),
    foreignKey({
      name: "adjustments_batch_fk",
      columns: [t.pharmacyId, t.batchId],
      foreignColumns: [batches.pharmacyId, batches.id],
    }),
    check("adjustments_quantity_positive", sql`${t.quantity} > 0`),
  ],
);

export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    pharmacyId: tenant(),
    key: text("key").notNull(),
    type: notificationType("type").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    medicineId: uuid("medicine_id"),
    read: boolean("read").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    unique("notifications_condition_key").on(t.pharmacyId, t.key),
    foreignKey({
      name: "notifications_medicine_fk",
      columns: [t.pharmacyId, t.medicineId],
      foreignColumns: [medicines.pharmacyId, medicines.id],
    }).onDelete("cascade"),
  ],
);

/* Attempt counters for sign-in and the like. Not tenant data; the daily job removes old ones. */
export const throttles = pgTable(
  "throttles",
  {
    id: text("id").primaryKey(),
    count: integer("count").notNull(),
    expiresAt: instant("expires_at").notNull(),
  },
  (t) => [index("throttles_expiry_idx").on(t.expiresAt)],
);

export type Pharmacy = typeof pharmacies.$inferSelect;
export type User = typeof users.$inferSelect;
export type Role = User["role"];
export type Supplier = typeof suppliers.$inferSelect;
export type Medicine = typeof medicines.$inferSelect;
export type Batch = typeof batches.$inferSelect;
export type Sale = typeof sales.$inferSelect;
export type SaleLine = typeof saleLines.$inferSelect;
export type Purchase = typeof purchases.$inferSelect;
export type PurchaseLine = typeof purchaseLines.$inferSelect;
export type Adjustment = typeof adjustments.$inferSelect;
export type AdjustmentReason = Adjustment["reason"];
export type Notification = typeof notifications.$inferSelect;
export type NotificationType = Notification["type"];
