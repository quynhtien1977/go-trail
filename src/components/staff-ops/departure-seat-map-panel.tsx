"use client";

import { useEffect, useEffectEvent, useId, useRef } from "react";
import { Bus } from "lucide-react";
import { SeatMap } from "@/components/booking/seat-map";
import { departureApi } from "@/lib/staff-ops-client";
import { EmptyState, RefreshButton, ResourceView, useResource } from "./shared";

export function DepartureSeatMapPanel({ departureId, refreshKey = null }: {
  departureId: number;
  refreshKey?: string | null;
}) {
  const headingId = useId();
  const seatMap = useResource(
    `departure-seat-map:${departureId}`,
    () => departureApi.seatMap(departureId),
  );
  const lastSyncRef = useRef<{ departureId: number; key: string | null }>({ departureId, key: null });
  const reloadSeatMap = useEffectEvent(() => seatMap.reload());

  // Refresh only when the loaded vehicle/seat snapshot actually changes after initial load,
  // avoiding a duplicate fetch and unmount flicker when AssignmentPanel finishes its first read.
  useEffect(() => {
    const prev = lastSyncRef.current;
    if (prev.departureId !== departureId) {
      lastSyncRef.current = { departureId, key: refreshKey };
      return;
    }
    if (refreshKey === null) return;
    if (prev.key !== null && prev.key !== refreshKey) {
      reloadSeatMap();
    }
    lastSyncRef.current = { departureId, key: refreshKey };
  }, [departureId, refreshKey]);

  return (
    <section className="space-y-3 border-t border-[#D8E2EF] pt-5" aria-labelledby={headingId}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 id={headingId} className="text-sm font-bold text-[#263449]">Sơ đồ ghế chuyến</h4>
        <RefreshButton
          onClick={seatMap.reload}
          loading={seatMap.loading}
          label="Làm mới sơ đồ ghế"
        />
      </div>

      <ResourceView
        resource={seatMap}
        loadingLabel="Đang tải sơ đồ ghế..."
        errorTitle="Không thể tải sơ đồ ghế"
        isEmpty={(data) => data.vehicles.length === 0}
        empty={(
          <EmptyState
            icon={<Bus className="size-9 text-[#3D4E66]/60" aria-hidden />}
            title="Chưa có sơ đồ ghế"
            message="Chuyến chưa được gán xe nên chưa có sơ đồ ghế."
          />
        )}
      >
        {(data) => {
          const allSeats = data.vehicles.flatMap((vehicle) => vehicle.seats);
          const total = allSeats.length;
          const sold = allSeats.filter((seat) => seat.status === "Sold").length;
          const locked = allSeats.filter((seat) => seat.status === "Locked").length;
          const available = allSeats.filter((seat) => seat.status === "Available").length;

          return (
            <div className="space-y-3">
              {total > 0 && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums text-[#3D4E66]">
                  <span>
                    Đã bán: <strong className="font-bold text-[#263449]">{sold}/{total}</strong>
                  </span>
                  <span>
                    Đang giữ: <strong className="font-bold text-[#8A5A00]">{locked}</strong>
                  </span>
                  <span>
                    Còn trống: <strong className="font-bold text-[#186734]">{available}</strong>
                  </span>
                </div>
              )}
              <SeatMap map={data} readOnly />
            </div>
          );
        }}
      </ResourceView>
    </section>
  );
}
