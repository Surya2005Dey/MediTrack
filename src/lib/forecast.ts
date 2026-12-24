/*
 * The "brain" of MediTrack. Pure functions, no database.
 * Deliberately simple so a pharmacist can check the numbers by hand.
 */
import { addDays, daysBetween } from "@/lib/format";

export const VELOCITY_WINDOW_DAYS = 30;
/** never divide by fewer days than this, so one busy first day does not inflate the rate */
export const MIN_WINDOW_DAYS = 7;
/** expiry risk is only predicted for batches expiring within this horizon */
export const RISK_HORIZON_DAYS = 180;
/** with no sales at all, wait this long before calling stock "not selling" */
export const MIN_HISTORY_DAYS = 14;
export const OVERSTOCK_DAYS = 120;

export interface BatchInput {
  id: string;
  batchNo: string;
  expiryDate: Date;
  quantity: number;
  costPrice: number;
  sellPrice: number;
  supplierId?: string;
  supplierName?: string;
  returnWindowDays?: number;
}

export interface BatchRisk extends BatchInput {
  daysToExpiry: number; // negative = expired
  expired: boolean;
  atRiskQty: number; // units predicted to remain unsold at expiry (all units if expired)
  atRiskValue: number; // at cost
  returnBy?: Date;
  daysToReturn?: number; // negative = window closed
}

export interface MedicineForecast {
  dailySales: number;
  stock: number; // sellable (not expired)
  usable: number; // stock that counts towards cover (predicted waste removed)
  expiredQty: number;
  atRiskQty: number; // not yet expired, predicted to expire unsold
  atRiskValue: number;
  daysOfStock: number | null; // null = not selling
  reorderPoint: number;
  suggestedOrder: number;
  lowStock: boolean;
  overstock: boolean;
  batches: BatchRisk[]; // FEFO order
}

export function dailyVelocity(unitsSoldInWindow: number, historyDays: number): number {
  const window = Math.min(VELOCITY_WINDOW_DAYS, Math.max(MIN_WINDOW_DAYS, historyDays));
  return unitsSoldInWindow / window;
}

export function forecastMedicine(input: {
  batches: BatchInput[];
  unitsSold: number; // in the last VELOCITY_WINDOW_DAYS
  historyDays: number; // days since the medicine was added
  today: Date;
  reorderLevel: number;
  leadTimeDays: number;
  coverDays: number;
  /** has this medicine ever been sold? then an empty shelf always matters */
  everSold?: boolean;
}): MedicineForecast {
  const { today, unitsSold, historyDays } = input;
  const velocity = dailyVelocity(unitsSold, historyDays);
  const canPredict = unitsSold > 0 || historyDays >= MIN_HISTORY_DAYS;

  const ordered = input.batches
    .filter((b) => b.quantity > 0)
    .sort((a, b) => a.expiryDate.getTime() - b.expiryDate.getTime());

  let allocated = 0; // demand already taken by earlier-expiring batches (FEFO)
  const batches: BatchRisk[] = ordered.map((b) => {
    const daysToExpiry = daysBetween(today, b.expiryDate);
    const expired = daysToExpiry < 0;
    let atRiskQty = 0;

    if (expired) {
      atRiskQty = b.quantity;
    } else {
      // the expiry day itself is still a selling day
      const demandByExpiry = velocity * (daysToExpiry + 1);
      const sellable = Math.max(0, Math.min(b.quantity, Math.floor(demandByExpiry - allocated)));
      allocated += sellable;
      if (canPredict && daysToExpiry <= RISK_HORIZON_DAYS) atRiskQty = b.quantity - sellable;
    }

    const returnBy =
      b.returnWindowDays === undefined ? undefined : addDays(b.expiryDate, -b.returnWindowDays);

    return {
      ...b,
      daysToExpiry,
      expired,
      atRiskQty,
      atRiskValue: atRiskQty * b.costPrice,
      returnBy,
      daysToReturn: returnBy ? daysBetween(today, returnBy) : undefined,
    };
  });

  const live = batches.filter((b) => !b.expired);
  const stock = live.reduce((n, b) => n + b.quantity, 0);
  const expiredQty = batches.reduce((n, b) => n + (b.expired ? b.quantity : 0), 0);
  const atRiskQty = live.reduce((n, b) => n + b.atRiskQty, 0);
  const atRiskValue = live.reduce((n, b) => n + b.atRiskValue, 0);

  // with no sales there is nothing to run out of, so unsold stock still counts as cover
  const usable = velocity === 0 ? stock : stock - atRiskQty;
  const reorderPoint = Math.max(input.reorderLevel, Math.ceil(velocity * input.leadTimeDays));
  const soldOut = stock === 0 && (input.everSold === true || unitsSold > 0);
  const lowStock = soldOut || (reorderPoint > 0 && usable <= reorderPoint);
  const target = Math.max(
    Math.ceil(velocity * (input.leadTimeDays + input.coverDays)),
    input.reorderLevel * 2,
  );
  const suggestedOrder = lowStock ? Math.max(0, target - usable) : 0;
  const daysOfStock = velocity > 0 ? Math.floor(stock / velocity) : null;
  const overstock =
    !lowStock && canPredict && stock > 0 && (daysOfStock === null || daysOfStock > OVERSTOCK_DAYS);

  return {
    dailySales: velocity,
    stock,
    usable,
    expiredQty,
    atRiskQty,
    atRiskValue,
    daysOfStock,
    reorderPoint,
    suggestedOrder,
    lowStock,
    overstock,
    batches,
  };
}
