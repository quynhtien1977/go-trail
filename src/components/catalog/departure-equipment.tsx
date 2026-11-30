import Image from "next/image";
import { BusFront, Package } from "lucide-react";
import { formatCount } from "@/lib/customer-account-ui";
import type { DepartureEquipmentDto } from "@/schemas/catalog";

export function DepartureEquipment({ vehicles, supplies }: DepartureEquipmentDto) {
  if (!vehicles.length && !supplies.length) return null;

  return (
    <section aria-label="Xe và vật tư theo chuyến" className="space-y-3 border-t border-neutral-100 pt-4">
      <h3 className="text-lg font-bold text-black">Xe và vật tư theo chuyến</h3>
      {vehicles.length > 0 && (
        <ul aria-label="Xe đưa đón" className="space-y-2">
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
      )}
      {supplies.length > 0 && (
        <div>
          <h4 className="mb-2 text-sm font-bold text-black">Vật tư đang cấp cho chuyến</h4>
          <ul className="divide-y divide-neutral-100 overflow-hidden rounded-[6px] border border-neutral-200">
            {supplies.map(item => (
              <li key={item.name} className="flex items-center gap-2.5 px-2.5 py-1.5">
                <span className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded bg-neutral-50">
                  {item.image_url
                    ? <Image src={item.image_url} alt="" width={44} height={44} unoptimized className="size-full object-contain" />
                    : <Package aria-hidden="true" className="size-5 text-[#186734]" />}
                </span>
                <div className="min-w-0 wrap-anywhere">
                  <p className="text-sm font-medium text-neutral-800">{item.name}</p>
                  <p className="mt-0.5 text-xs font-semibold tabular-nums text-[#186734]">{formatCount(item.quantity)} {item.unit}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
