"use client";

import { Pagination } from "@/components/ui/pagination";

import { useState } from "react";
import type { DepartureOptionDto } from "@/schemas/departure";
import { departureApi, formatVietnamDate } from "@/lib/staff-ops-client";
import { departureStatusLabel, ErrorState, SelectField, useResource } from "./shared";

export function departureOptionLabel(item: DepartureOptionDto) {
  return `${item.trip_name} · ${formatVietnamDate(item.departure_date)} · ${departureStatusLabel[item.status].label}`;
}

export function StaffDepartureSelect({ id, value, onSelect }: {
  id: string; value: DepartureOptionDto | null; onSelect: (value: DepartureOptionDto | null) => void;
}) {
  const [page, setPage] = useState(1);
  const result = useResource(`departure-options:${page}`, () => departureApi.options({ page, pageSize: 20 }));
  const items = result.data?.items ?? [];
  const options = value && !items.some(item => item.departure_id === value.departure_id) ? [value, ...items] : items;
  return (
    <div className="space-y-2">
      <SelectField id={id} label="Chọn chuyến" value={value ? String(value.departure_id) : ""}
        onChange={id => onSelect(options.find(item => String(item.departure_id) === id) ?? null)}
        disabled={result.loading || !!result.error || options.length === 0}
        options={[{ value: "", label: result.loading ? "Đang tải chuyến…" : options.length ? "Chọn theo tuyến và giờ khởi hành" : "Chưa có chuyến" },
          ...options.map(item => ({ value: String(item.departure_id), label: departureOptionLabel(item) }))]} />
      {result.error && <ErrorState title="Không tải được danh sách chuyến" message={result.error} onRetry={result.reload} />}
      {result.data && <Pagination label="Phân trang danh sách chuyến" noun="chuyến" {...result.data.pagination} onChange={setPage} disabled={result.loading} />}
    </div>
  );
}
