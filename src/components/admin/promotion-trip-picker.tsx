"use client";

import { useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { fetchStaffTrips, formatVnd } from "@/lib/catalog-client";
import type { TripSummaryDto } from "@/schemas/catalog";
import { maxPromotionTrips } from "@/schemas/promotions";

export async function loadPromotionTrips() {
  const first = await fetchStaffTrips({ pageSize: 50, view: "options" });
  const trips = [...first.items];
  for (let page = 2; page <= first.pagination.totalPages; page++) {
    trips.push(...(await fetchStaffTrips({ page, pageSize: 50, view: "options" })).items);
  }
  return trips;
}

function searchKey(value: string) {
  return value.trim().toLocaleLowerCase("vi").normalize("NFD").replace(/\p{M}/gu, "").replaceAll("đ", "d");
}

export function PromotionTripPicker({ trips, picked, onChange, showPrices = false }: {
  trips: TripSummaryDto[];
  picked: number[];
  onChange: (ids: number[]) => void;
  showPrices?: boolean;
}) {
  const [query, setQuery] = useState("");
  const searchId = useId();
  const matches = trips.filter(trip => (trip.is_active || picked.includes(trip.trip_id))
    && searchKey(`${trip.name} ${trip.city}`).includes(searchKey(query)));
  const available = matches.filter(trip => trip.is_active && !picked.includes(trip.trip_id));

  return <div className="space-y-2">
    <Input id={searchId} type="search" label="Tìm theo tên tuyến hoặc tỉnh/thành" value={query} onChange={event => setQuery(event.target.value)} />
    <div className="flex flex-wrap items-center gap-x-3 text-sm">
      <p className="mr-auto font-semibold" role="status">Đã chọn {picked.length} tuyến</p>
      <button type="button" className="min-h-10 cursor-pointer font-semibold text-[#2458A6] underline disabled:cursor-not-allowed disabled:opacity-50"
        disabled={!available.length || picked.length + available.length > maxPromotionTrips}
        onClick={() => onChange([...picked, ...available.map(trip => trip.trip_id)])}>Chọn kết quả</button>
      {picked.length > 0 && <button type="button" className="min-h-10 cursor-pointer underline" onClick={() => onChange([])}>Bỏ chọn tất cả</button>}
    </div>
    <div className="max-h-56 overflow-y-auto rounded-[6px] border border-[#D8E2EF] px-3">
      {matches.map(trip => {
        const checked = picked.includes(trip.trip_id);
        return <label key={trip.trip_id} className="flex min-h-11 cursor-pointer items-center gap-2 border-b border-[#D8E2EF] py-2 text-sm last:border-0 has-[:disabled]:cursor-not-allowed">
          <input type="checkbox" className="size-4 shrink-0 accent-[#2458A6]" checked={checked}
            disabled={!checked && (!trip.is_active || picked.length >= maxPromotionTrips)}
            onChange={event => onChange(event.target.checked ? [...picked, trip.trip_id] : picked.filter(id => id !== trip.trip_id))} />
          <span className="min-w-0 flex-1 wrap-anywhere font-semibold">{trip.name}
            <span className="font-normal text-[#3D4E66]"> · {trip.is_active ? trip.city : "Tuyến tạm ẩn"}</span>
          </span>
          {showPrices && <span className="shrink-0 tabular-nums">{formatVnd(trip.base_price)}</span>}
        </label>;
      })}
      {!matches.length && <p className="py-3 text-sm text-[#3D4E66]">Không tìm thấy tuyến phù hợp.</p>}
    </div>
  </div>;
}
