import { formatVnd } from "@/lib/catalog-client";
import { cn } from "@/lib/utils";
import type { FareBreakdown } from "@/schemas/fare";

export function FareLines({
  fare,
  section = "all",
  rowClassName,
}: {
  fare: FareBreakdown;
  section?: "all" | "automatic" | "voucher";
  rowClassName?: string;
}) {
  const automatic = section !== "voucher" ? [
    { label: "Giảm giá tuyến", amount: fare.departure_discount },
    { label: `Giảm mua nhiều ghế (${fare.group_percent}%)`, amount: fare.group_discount },
  ] : [];
  const discounts = section !== "automatic" && fare.voucher_code
    ? [...automatic, { label: `Mã giảm giá ${fare.voucher_code}`, amount: fare.voucher_discount }]
    : automatic;
  return <>
    {section !== "voucher" && (
      <div className={cn("flex justify-between gap-3 py-2", rowClassName)}>
        <dt>Giá gốc × {fare.seat_count} ghế</dt>
        <dd>{formatVnd(fare.original_subtotal)}</dd>
      </div>
    )}
    {discounts.filter(line => line.amount !== "0").map(line => (
      <div key={line.label} className={cn("flex justify-between gap-3 py-2 text-forest-dark", rowClassName)}>
        <dt className="min-w-0 break-words">{line.label}</dt>
        <dd className="shrink-0">−{formatVnd(line.amount)}</dd>
      </div>
    ))}
  </>;
}
