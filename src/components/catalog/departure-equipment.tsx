import Image from "next/image";
import { BusFront, Package } from "lucide-react";
import { formatCount } from "@/lib/customer-account-ui";
import type { DepartureEquipmentDto } from "@/schemas/catalog";

export function DepartureVehicles({ vehicles }: Pick<DepartureEquipmentDto, "vehicles">) {
  if (!vehicles.length) return null;

  return (
    <section aria-labelledby="departure-vehicles-heading" className="space-y-3 border-t border-neutral-100 pt-4">
      <h3 id="departure-vehicles-heading" className="text-lg font-bold text-black">Xe đưa đón</h3>
      <ul className="space-y-2">
        {vehicles.map((vehicle, index) => (
          <li key={index} className="overflow-hidden rounded-[6px] border border-neutral-200 bg-white">
            {vehicle.image_url && (
              <Image src={vehicle.image_url} alt="" width={640} height={360} unoptimized
                className="aspect-[16/8] w-full bg-neutral-100 object-cover" />
            )}
            <div className="flex items-center gap-2.5 px-3 py-2.5">
              <BusFront aria-hidden="true" className="size-5 shrink-0 text-[#186734]" />
              <div className="min-w-0">
                <p className="wrap-anywhere text-sm font-bold text-black">{vehicle.vehicle_type}</p>
                <p className="text-xs text-neutral-600">{vehicle.seat_count} chỗ</p>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function DepartureSupplies({ supplies }: Pick<DepartureEquipmentDto, "supplies">) {
  if (!supplies.length) return null;
  return (
    <section aria-labelledby="departure-supplies-heading" className="mt-6 space-y-3 border-t border-neutral-200 pt-5">
      <h3 id="departure-supplies-heading" className="text-lg font-bold text-black">Vật tư Go-Trail chuẩn bị cho chuyến</h3>
      <ul className="grid gap-2 sm:grid-cols-2">
        {supplies.map(item => (
          <li key={item.name} className="flex items-center gap-3 rounded-[6px] border border-neutral-200 bg-white p-2.5">
            <span className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded bg-neutral-50">
              {item.image_url
                ? <Image src={item.image_url} alt="" width={56} height={56} unoptimized className="size-full object-contain" />
                : <Package aria-hidden="true" className="size-5 text-[#186734]" />}
            </span>
            <div className="min-w-0 wrap-anywhere">
              <p className="text-sm font-medium text-neutral-800">{item.name}</p>
              <p className="mt-0.5 text-xs font-semibold tabular-nums text-[#186734]">{formatCount(item.quantity)} {item.unit}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
