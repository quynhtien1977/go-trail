"use client";

import { LockKeyhole } from "lucide-react";
import type { SeatMapDto } from "@/schemas/seat-map";
import { seatFloors } from "@/lib/booking-presentation";

const statusLabels = { Available: "Còn trống", Locked: "Đang được giữ", Sold: "Đã bán" };

function SteeringWheel({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="2.2" />
      <path d="M3.4 9.5h17.2" />
      <path d="M12 14.2V21" />
    </svg>
  );
}

export function SeatMap({ map, selected = [], onToggle, disabled = false, readOnly = false }: {
  map: SeatMapDto; selected?: number[]; onToggle?: (id: number) => void; disabled?: boolean; readOnly?: boolean;
}) {
  const legendItems = readOnly
    ? [
      ["border-[#D1D5DB] bg-white", "Còn trống"],
      ["border-[#4B5563] bg-[#4B5563]", "Đã bán"],
      ["border-[#8A5A00] bg-[#FFF8E1]", "Đang giữ"],
    ]
    : [
      ["border-[#D1D5DB] bg-white", "Còn trống"],
      ["border-[#4B5563] bg-[#4B5563]", "Đã bán"],
      ["border-2 border-[#FEBB02] bg-[#FFF3C4]", "Đang chọn"],
      ["border-[#8A5A00] bg-[#FFF8E1]", "Đang giữ"],
    ];

  return (
    <div className="space-y-5">
      {map.vehicles.map((vehicle, index) => (
        <section key={vehicle.dep_vehicle_id} aria-label={`Xe ${index + 1}: ${vehicle.vehicle_type}`} className="space-y-3">
          {(map.vehicles.length > 1 || Boolean(vehicle.plate_number)) && (
            <h4 className="text-sm font-bold text-[#263449]">
              Xe {index + 1} · {vehicle.vehicle_type}
              {vehicle.plate_number && (
                <span className="ml-1.5 font-mono font-semibold text-[#3D4E66]">({vehicle.plate_number})</span>
              )}
            </h4>
          )}
          {vehicle.seats.length === 0 && <p className="text-sm text-[#5C636A]">Xe này chưa có sơ đồ ghế.</p>}
          {seatFloors(vehicle.seats).map((floor, _, floors) => {
            const splitFourColumnsWithAisle = floor.columns === 4;
            const gridTemplateColumns = splitFourColumnsWithAisle
              ? "repeat(2, minmax(40px, 1fr)) 20px repeat(2, minmax(40px, 1fr))"
              : `repeat(${floor.columns}, minmax(38px, 1fr))`;

            return (
              <div key={floor.level} className="space-y-2">
                {floors.length > 1 && <h5 className="text-sm font-semibold">Tầng {floor.level}</h5>}
                <div className="rounded-[18px] border border-neutral-200 bg-[#FAFAFA] p-4 shadow-xs">
                  {/* Vô lăng đầu xe */}
                  <div className="mb-4 flex items-center justify-start pl-1">
                    <SteeringWheel className="size-8 text-[#6B7280]" />
                  </div>

                  {/* Lưới ghế đầy đủ các hàng (Full Seat Map, không scroll dọc riêng) */}
                  <div className="overflow-x-auto pb-1" role="group" aria-label={`Sơ đồ xe ${index + 1}, tầng ${floor.level}`}>
                    <div
                      className="grid gap-x-2 gap-y-2.5"
                      style={{
                        gridTemplateColumns,
                        gridTemplateRows: `repeat(${floor.rows}, 40px)`,
                        minWidth: splitFourColumnsWithAisle ? 200 : floor.columns * 44,
                      }}
                    >
                      {floor.seats.map(({ seat, column, row }) => {
                        const active = !readOnly && selected.includes(seat.dep_seat_id);
                        const gridColumn = splitFourColumnsWithAisle && column >= 3 ? column + 1 : column;
                        const isSold = seat.status === "Sold";
                        const isLocked = seat.status === "Locked";
                        const seatClass = isSold
                          ? `${readOnly ? "" : "cursor-not-allowed "}border-[#4B5563] bg-[#4B5563] font-semibold text-white`
                          : isLocked
                            ? `${readOnly ? "" : "cursor-not-allowed "}border-[#8A5A00] bg-[#FFF8E1] font-semibold text-[#8A5A00]`
                            : active
                              ? `border-2 border-[#FEBB02] bg-[#FFF3C4] font-bold text-black ${disabled ? "cursor-not-allowed" : "cursor-pointer"}`
                              : `border-[#D1D5DB] bg-white text-[#212529] ${readOnly ? "" : disabled ? "cursor-default" : "cursor-pointer hover:border-black"}`;

                        if (readOnly) {
                          return (
                            <div
                              key={seat.dep_seat_id}
                              role="img"
                              aria-label={`Ghế ${seat.seat_name}, ${statusLabels[seat.status]}`}
                              style={{ gridColumn, gridRow: row }}
                              className={`flex min-w-0 flex-col items-center justify-center rounded-[6px] border text-xs font-medium ${seatClass}`}
                            >
                              {isLocked && <LockKeyhole aria-hidden="true" className="size-3" />}
                              <span className="max-w-full truncate">{seat.seat_name}</span>
                            </div>
                          );
                        }

                        return (
                          <button
                            key={seat.dep_seat_id}
                            type="button"
                            disabled={disabled || seat.status !== "Available"}
                            aria-pressed={active}
                            aria-label={`Ghế ${seat.seat_name}, ${active ? "đang chọn" : statusLabels[seat.status]}`}
                            onClick={() => onToggle?.(seat.dep_seat_id)}
                            style={{ gridColumn, gridRow: row }}
                            className={`flex min-w-0 flex-col items-center justify-center rounded-[6px] border text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black ${seatClass}`}
                          >
                            {isLocked && <LockKeyhole aria-hidden="true" className="size-3" />}
                            <span className="max-w-full truncate">{seat.seat_name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Chú thích trạng thái ghế bên trong khung xe */}
                  <div className="mt-5 border-t border-neutral-200/80 pt-3">
                    <ul
                      aria-label="Chú thích trạng thái ghế"
                      className={readOnly
                        ? "flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-[#212529]"
                        : "mx-auto grid w-fit grid-cols-2 gap-x-6 gap-y-2 text-xs text-[#212529]"}
                    >
                      {legendItems.map(([color, label]) => (
                        <li key={label} className="flex items-center gap-1.5 whitespace-nowrap">
                          <span aria-hidden="true" className={`size-3.5 shrink-0 rounded-[3px] border ${color}`} />
                          {label}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}
