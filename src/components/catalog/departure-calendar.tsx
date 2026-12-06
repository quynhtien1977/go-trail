"use client";

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { formatVietnamDateTime, formatVnd } from "@/lib/catalog-client";
import type { DepartureDto } from "@/schemas/catalog";

const WEEKDAY_LABELS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"] as const;

export function toVietnamDateKey(isoString: string): string | null {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return null;
  // en-CA formats reliably as YYYY-MM-DD in the target timezone
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function parseMonthFromDateKey(dateKey: string): { year: number; month: number } {
  const [y, m] = dateKey.split("-").map(Number);
  return { year: y, month: m };
}

export function shiftCalendarMonth(
  current: { year: number; month: number },
  delta: -1 | 1,
): { year: number; month: number } {
  const zeroBased = current.month - 1 + delta;
  const target = new Date(Date.UTC(current.year, zeroBased, 1));
  return {
    year: target.getUTCFullYear(),
    month: target.getUTCMonth() + 1,
  };
}

export function buildMonthGrid(year: number, month: number): {
  leadingEmpty: number;
  daysInMonth: number;
} {
  // Day of week (0 = Sunday/CN .. 6 = Saturday/T7) for the 1st of month
  const firstDayUtc = new Date(Date.UTC(year, month - 1, 1));
  const leadingEmpty = firstDayUtc.getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { leadingEmpty, daysInMonth };
}

export function DepartureCalendar({
  departures,
  selectedDeparture,
  bookingLocked,
  onSelectDeparture,
}: {
  departures: DepartureDto[];
  selectedDeparture: DepartureDto | null;
  bookingLocked: boolean;
  onSelectDeparture: (depId: string) => void;
}) {
  const departuresByDate = useMemo(() => {
    const map = new Map<string, DepartureDto[]>();
    for (const dep of departures) {
      const key = toVietnamDateKey(dep.departure_date);
      if (!key) continue;
      const list = map.get(key);
      if (list) list.push(dep);
      else map.set(key, [dep]);
    }
    return map;
  }, [departures]);

  const selectedDateKey = selectedDeparture
    ? toVietnamDateKey(selectedDeparture.departure_date)
    : null;

  const defaultMonth = useMemo(() => {
    if (selectedDateKey) return parseMonthFromDateKey(selectedDateKey);
    const firstKey = departures.length > 0 ? toVietnamDateKey(departures[0].departure_date) : null;
    if (firstKey) return parseMonthFromDateKey(firstKey);
    const nowKey = toVietnamDateKey(new Date().toISOString())!;
    return parseMonthFromDateKey(nowKey);
  }, [selectedDateKey, departures]);

  const [monthOverride, setMonthOverride] = useState<{
    anchorKey: string | null;
    year: number;
    month: number;
  } | null>(null);

  const visibleMonth =
    monthOverride && monthOverride.anchorKey === selectedDateKey
      ? { year: monthOverride.year, month: monthOverride.month }
      : defaultMonth;

  const { leadingEmpty, daysInMonth } = buildMonthGrid(visibleMonth.year, visibleMonth.month);
  const selectedDayDepartures = selectedDateKey ? departuresByDate.get(selectedDateKey) ?? [] : [];

  return (
    <div className="space-y-3">
      <div className="rounded-[10px] border border-neutral-200 bg-white p-4 shadow-xs">
        {/* Month Navigation */}
        <div className="mb-3 flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              const next = shiftCalendarMonth(visibleMonth, -1);
              setMonthOverride({ anchorKey: selectedDateKey, ...next });
            }}
            aria-label="Tháng trước"
            className="flex size-8 items-center justify-center rounded-[6px] text-neutral-600 hover:bg-neutral-100 cursor-pointer"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <p className="m-0 text-[15px] font-bold text-black">
            Tháng {visibleMonth.month}/{visibleMonth.year}
          </p>
          <button
            type="button"
            onClick={() => {
              const next = shiftCalendarMonth(visibleMonth, 1);
              setMonthOverride({ anchorKey: selectedDateKey, ...next });
            }}
            aria-label="Tháng sau"
            className="flex size-8 items-center justify-center rounded-[6px] text-neutral-600 hover:bg-neutral-100 cursor-pointer"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        {/* Weekday Headers */}
        <div className="mb-2 grid grid-cols-7 border-b border-neutral-200 pb-2 text-center text-[12px] font-medium text-neutral-500">
          {WEEKDAY_LABELS.map((label) => (
            <span key={label}>{label}</span>
          ))}
        </div>

        {/* Days Grid */}
        <div className="grid grid-cols-7 gap-y-1 text-center">
          {Array.from({ length: leadingEmpty }, (_, idx) => (
            <span key={`empty-${idx}`} aria-hidden="true" className="h-9" />
          ))}

          {Array.from({ length: daysInMonth }, (_, idx) => {
            const day = idx + 1;
            const dateKey = `${visibleMonth.year}-${String(visibleMonth.month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
            const dayDepartures = departuresByDate.get(dateKey) ?? [];
            const hasDeparture = dayDepartures.length > 0;
            const isSelected =
              hasDeparture &&
              dayDepartures.some((d) => d.departure_id === selectedDeparture?.departure_id);

            if (!hasDeparture) {
              return (
                <button
                  key={dateKey}
                  type="button"
                  disabled
                  aria-label={`Ngày ${day}/${visibleMonth.month}/${visibleMonth.year} không có chuyến`}
                  className="mx-auto flex h-9 w-9 cursor-not-allowed items-center justify-center rounded-[8px] text-[14px] font-normal text-neutral-400"
                >
                  {day}
                </button>
              );
            }

            return (
              <button
                key={dateKey}
                type="button"
                disabled={bookingLocked}
                aria-pressed={isSelected}
                aria-label={`Chọn ngày khởi hành ${day}/${visibleMonth.month}/${visibleMonth.year}`}
                onClick={() => onSelectDeparture(String(dayDepartures[0].departure_id))}
                className={`mx-auto flex h-9 w-9 items-center justify-center rounded-[8px] text-[14px] font-bold transition-colors ${
                  bookingLocked ? "cursor-not-allowed opacity-60" : "cursor-pointer"
                } ${
                  isSelected
                    ? "bg-[#FEBB02] text-black shadow-xs"
                    : "text-black hover:bg-[#FFF3CC]"
                }`}
              >
                {day}
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Departure Summary */}
      {selectedDeparture && (
        <div className="flex items-center justify-between gap-2 rounded-[6px] border border-[#FEBB02] bg-[#FFF9E6] px-3 py-2.5">
          <div>
            <p className="m-0 text-[13px] font-bold text-black">
              {formatVietnamDateTime(selectedDeparture.departure_date, {
                weekday: "long",
                day: "2-digit",
                month: "2-digit",
                year: "numeric",
              })}
            </p>
            <p className="m-0 mt-0.5 text-[12px] text-neutral-600">
              Hạn chốt vé:{" "}
              {formatVietnamDateTime(selectedDeparture.booking_deadline, {
                day: "2-digit",
                month: "2-digit",
              })}
            </p>
          </div>
          <span className="text-[14px] font-bold text-[#186734] whitespace-nowrap">
            {formatVnd(selectedDeparture.price)}
          </span>
        </div>
      )}

      {/* Multiple departures on the same calendar day */}
      {selectedDayDepartures.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {selectedDayDepartures.map((dep) => {
            const active = dep.departure_id === selectedDeparture?.departure_id;
            return (
              <button
                key={dep.departure_id}
                type="button"
                disabled={bookingLocked}
                onClick={() => onSelectDeparture(String(dep.departure_id))}
                className={`rounded-[6px] border px-2.5 py-1 text-xs font-bold transition-colors ${
                  bookingLocked ? "cursor-not-allowed opacity-60" : "cursor-pointer"
                } ${
                  active
                    ? "border-[#FEBB02] bg-[#FEBB02] text-black"
                    : "border-neutral-300 bg-white text-neutral-800 hover:border-neutral-500"
                }`}
              >
                {formatVietnamDateTime(dep.departure_date, {
                  hour: "2-digit",
                  minute: "2-digit",
                })}{" "}
                · {formatVnd(dep.price)}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
