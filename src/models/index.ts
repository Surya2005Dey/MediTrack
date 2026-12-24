import mongoose, { Schema, Types, type Model } from "mongoose";

/*
 * Rules for every query:
 *  - every model except Pharmacy (and login-by-email on User) MUST be filtered by pharmacyId
 *  - money is stored as integer minor units (paise / cents)
 *  - calendar dates (expiry) are stored as UTC midnight
 */

export type Role = "owner" | "staff";
export type AdjustmentReason = "supplier_return" | "expired" | "damaged" | "count_correction";
export type NotificationType = "expired" | "expiring" | "at_risk" | "low_stock" | "return_window";

export interface IPharmacy {
  _id: Types.ObjectId;
  name: string;
  phone?: string;
  address?: string;
  currency: string;
  timezone: string;
  expiryAlertDays: number;
  coverDays: number;
  billSeq: number;
  isDemo: boolean;
  createdAt: Date;
}

export interface IUser {
  _id: Types.ObjectId;
  pharmacyId: Types.ObjectId;
  name: string;
  email: string;
  passwordHash: string;
  role: Role;
  active: boolean;
  /** bumped on password change, which signs out every older session */
  sessionVersion: number;
  /** hash of the one emailed reset link that currently works, if any */
  resetTokenHash?: string;
  resetExpires?: Date;
  createdAt: Date;
}

export interface ISupplier {
  _id: Types.ObjectId;
  pharmacyId: Types.ObjectId;
  name: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  leadTimeDays: number;
  returnWindowDays: number;
  createdAt: Date;
}

export interface IMedicine {
  _id: Types.ObjectId;
  pharmacyId: Types.ObjectId;
  name: string;
  genericName?: string;
  form: string;
  unit: string;
  shelf?: string;
  reorderLevel: number;
  createdAt: Date;
}

export interface IBatch {
  _id: Types.ObjectId;
  pharmacyId: Types.ObjectId;
  medicineId: Types.ObjectId;
  supplierId?: Types.ObjectId;
  batchNo: string;
  expiryDate: Date;
  quantity: number;
  costPrice: number;
  sellPrice: number;
  createdAt: Date;
}

export interface IStockLine {
  medicineId: Types.ObjectId;
  batchId: Types.ObjectId;
  medicineName: string;
  batchNo: string;
  expiryDate: Date;
  quantity: number;
  costPrice: number;
  sellPrice: number;
}

export interface IPurchase {
  _id: Types.ObjectId;
  pharmacyId: Types.ObjectId;
  supplierId?: Types.ObjectId;
  supplierName?: string;
  invoiceNo?: string;
  lines: IStockLine[];
  totalCost: number;
  createdBy: Types.ObjectId;
  createdByName: string;
  createdAt: Date;
}

export interface ISale {
  _id: Types.ObjectId;
  pharmacyId: Types.ObjectId;
  billNo: number;
  customerName?: string;
  lines: IStockLine[];
  totalAmount: number;
  totalCost: number;
  createdBy: Types.ObjectId;
  createdByName: string;
  createdAt: Date;
}

export interface IAdjustment {
  _id: Types.ObjectId;
  pharmacyId: Types.ObjectId;
  medicineId: Types.ObjectId;
  batchId: Types.ObjectId;
  medicineName: string;
  batchNo: string;
  reason: AdjustmentReason;
  quantity: number;
  /** cost value of the units removed */
  value: number;
  note?: string;
  createdBy: Types.ObjectId;
  createdByName: string;
  createdAt: Date;
}

export interface INotification {
  _id: Types.ObjectId;
  pharmacyId: Types.ObjectId;
  key: string;
  type: NotificationType;
  title: string;
  body: string;
  medicineId?: Types.ObjectId;
  read: boolean;
  createdAt: Date;
}

const oid = Schema.Types.ObjectId;
const tenant = { type: oid, ref: "Pharmacy", required: true, index: true } as const;
const opts = { timestamps: true } as const;

const pharmacySchema = new Schema<IPharmacy>(
  {
    name: { type: String, required: true, trim: true },
    phone: String,
    address: String,
    currency: { type: String, default: "INR" },
    timezone: { type: String, default: "Asia/Kolkata" },
    expiryAlertDays: { type: Number, default: 90 },
    coverDays: { type: Number, default: 30 },
    billSeq: { type: Number, default: 0 },
    isDemo: { type: Boolean, default: false },
  },
  opts,
);

const userSchema = new Schema<IUser>(
  {
    pharmacyId: tenant,
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ["owner", "staff"], required: true },
    active: { type: Boolean, default: true },
    sessionVersion: { type: Number, default: 0 },
    resetTokenHash: { type: String, index: { sparse: true } },
    resetExpires: Date,
  },
  opts,
);

// names are unique per pharmacy ignoring case, even when two are added at the same moment
const uniqueName = {
  unique: true,
  collation: { locale: "en", strength: 2 },
  name: "pharmacy_name_ci",
};

const supplierSchema = new Schema<ISupplier>(
  {
    pharmacyId: tenant,
    name: { type: String, required: true, trim: true },
    contactPerson: String,
    phone: String,
    email: String,
    leadTimeDays: { type: Number, default: 3, min: 0 },
    returnWindowDays: { type: Number, default: 60, min: 0 },
  },
  opts,
);
supplierSchema.index({ pharmacyId: 1, name: 1 }, uniqueName);

const medicineSchema = new Schema<IMedicine>(
  {
    pharmacyId: tenant,
    name: { type: String, required: true, trim: true },
    genericName: String,
    form: { type: String, default: "Tablet" },
    unit: { type: String, default: "tablet" },
    shelf: String,
    reorderLevel: { type: Number, default: 0, min: 0 },
  },
  opts,
);
medicineSchema.index({ pharmacyId: 1, name: 1 }, uniqueName);

const batchSchema = new Schema<IBatch>(
  {
    pharmacyId: tenant,
    medicineId: { type: oid, ref: "Medicine", required: true },
    supplierId: { type: oid, ref: "Supplier" },
    batchNo: { type: String, required: true, trim: true, uppercase: true },
    expiryDate: { type: Date, required: true },
    quantity: { type: Number, required: true, min: 0 },
    costPrice: { type: Number, required: true, min: 0 },
    sellPrice: { type: Number, required: true, min: 0 },
  },
  opts,
);
batchSchema.index({ pharmacyId: 1, medicineId: 1, batchNo: 1 }, { unique: true });
batchSchema.index({ pharmacyId: 1, medicineId: 1, expiryDate: 1 });

const stockLineSchema = new Schema<IStockLine>(
  {
    medicineId: { type: oid, required: true },
    batchId: { type: oid, required: true },
    medicineName: String,
    batchNo: String,
    expiryDate: Date,
    quantity: { type: Number, required: true },
    costPrice: Number,
    sellPrice: Number,
  },
  { _id: false },
);

const purchaseSchema = new Schema<IPurchase>(
  {
    pharmacyId: tenant,
    supplierId: { type: oid, ref: "Supplier" },
    supplierName: String,
    invoiceNo: String,
    lines: [stockLineSchema],
    totalCost: Number,
    createdBy: { type: oid, ref: "User" },
    createdByName: String,
  },
  opts,
);
purchaseSchema.index({ pharmacyId: 1, createdAt: -1 });

const saleSchema = new Schema<ISale>(
  {
    pharmacyId: tenant,
    billNo: { type: Number, required: true },
    customerName: String,
    lines: [stockLineSchema],
    totalAmount: Number,
    totalCost: Number,
    createdBy: { type: oid, ref: "User" },
    createdByName: String,
  },
  opts,
);
saleSchema.index({ pharmacyId: 1, createdAt: -1 });
saleSchema.index({ pharmacyId: 1, "lines.batchId": 1 });

const adjustmentSchema = new Schema<IAdjustment>(
  {
    pharmacyId: tenant,
    medicineId: { type: oid, required: true },
    batchId: { type: oid, required: true },
    medicineName: String,
    batchNo: String,
    reason: {
      type: String,
      enum: ["supplier_return", "expired", "damaged", "count_correction"],
      required: true,
    },
    quantity: { type: Number, required: true },
    value: { type: Number, required: true },
    note: String,
    createdBy: { type: oid, ref: "User" },
    createdByName: String,
  },
  opts,
);
adjustmentSchema.index({ pharmacyId: 1, createdAt: -1 });

const notificationSchema = new Schema<INotification>(
  {
    pharmacyId: tenant,
    key: { type: String, required: true },
    type: { type: String, required: true },
    title: { type: String, required: true },
    body: { type: String, required: true },
    medicineId: { type: oid, ref: "Medicine" },
    read: { type: Boolean, default: false },
  },
  opts,
);
notificationSchema.index({ pharmacyId: 1, key: 1 }, { unique: true });

function define<T>(name: string, schema: Schema<T>): Model<T> {
  return (mongoose.models[name] as Model<T>) || mongoose.model<T>(name, schema);
}

export const Pharmacy = define<IPharmacy>("Pharmacy", pharmacySchema);
export const User = define<IUser>("User", userSchema);
export const Supplier = define<ISupplier>("Supplier", supplierSchema);
export const Medicine = define<IMedicine>("Medicine", medicineSchema);
export const Batch = define<IBatch>("Batch", batchSchema);
export const Purchase = define<IPurchase>("Purchase", purchaseSchema);
export const Sale = define<ISale>("Sale", saleSchema);
export const Adjustment = define<IAdjustment>("Adjustment", adjustmentSchema);
export const Notification = define<INotification>("Notification", notificationSchema);

export interface IThrottle {
  _id: string;
  count: number;
  expiresAt: Date;
}

/* Attempt counters for sign-in and the like. Not tenant data; the database removes old ones. */
const throttleSchema = new Schema<IThrottle>(
  { _id: String, count: Number, expiresAt: { type: Date, expires: 0 } },
  { versionKey: false },
);
export const Throttle = define<IThrottle>("Throttle", throttleSchema);

export const allModels = [
  Throttle,
  Pharmacy,
  User,
  Supplier,
  Medicine,
  Batch,
  Purchase,
  Sale,
  Adjustment,
  Notification,
] as const;
