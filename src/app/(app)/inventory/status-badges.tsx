import type { MedicineInsight } from "@/services/insights";

export function isExpiringSoon(m: MedicineInsight, alertDays: number) {
  return m.batches.some((b) => !b.expired && b.daysToExpiry <= alertDays);
}

export function StatusBadges({ m, alertDays }: { m: MedicineInsight; alertDays: number }) {
  const badges: [string, string][] = [];
  if (m.neverStocked) badges.push(["badge-amber", "Stock not entered"]);
  else if (m.stock === 0) badges.push(["badge-red", "Out of stock"]);
  else if (m.lowStock) badges.push(["badge-amber", "Low stock"]);
  if (m.expiredQty > 0) badges.push(["badge-red", "Expired on shelf"]);
  if (isExpiringSoon(m, alertDays)) badges.push(["badge-amber", "Expiring soon"]);
  if (m.atRiskQty > 0) badges.push(["badge-amber", "May not sell in time"]);
  if (m.overstock) badges.push(["badge-gray", "Overstocked"]);
  if (badges.length === 0) badges.push(["badge-green", "OK"]);

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {badges.map(([className, label]) => (
        <span key={label} className={className}>
          {label}
        </span>
      ))}
    </div>
  );
}
