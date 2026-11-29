"use client";

import Link from "next/link";
import { groupTripsForNavigation, type NavigationTrip } from "@/lib/catalog-navigation";
import type { useCatalogNavigation } from "./use-catalog-navigation";

export function CatalogNavigationList({ catalog, onNavigate, onPreview, selectedTripId, columns = false }: {
  catalog: ReturnType<typeof useCatalogNavigation>;
  onNavigate?: () => void;
  onPreview?: (trip: NavigationTrip) => void;
  selectedTripId?: number;
  columns?: boolean;
}) {
  const { state, page, setPage, reload } = catalog;
  if (state.phase === "loading") return <p role="status" className="py-2 text-sm text-neutral-400">Đang tải tuyến...</p>;
  if (state.phase === "error") {
    return (
      <div className="space-y-2 text-sm text-neutral-400">
        <p role="alert">Chưa tải được danh sách tuyến.</p>
        <button type="button" onClick={reload} className="font-semibold text-[#FEBB02] hover:underline">Thử lại</button>
      </div>
    );
  }

  const groups = groupTripsForNavigation(state.data.items);
  const pagination = state.data.pagination;
  return (
    <div className="space-y-4">
      {groups.length === 0 && <p role="status" className="text-sm text-neutral-400">Chưa có tuyến trong danh sách này.</p>}
      <div className={columns ? "grid grid-cols-2 gap-x-6 gap-y-4" : "space-y-4"}>
        {groups.map(({ city, trips }) => (
          <div key={city} className="min-w-0 space-y-2">
            <p className="break-words font-bold text-neutral-200">{city}</p>
            <ul className="space-y-2">
              {trips.map((trip) => (
                <li key={trip.trip_id}>
                  <Link href={trip.href} onClick={onNavigate}
                    onMouseEnter={() => onPreview?.(trip)} onFocus={() => onPreview?.(trip)}
                    className={`block break-words transition-colors hover:text-[#FEBB02] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#FEBB02] ${selectedTripId === trip.trip_id ? "text-[#FEBB02]" : "text-neutral-400"}`}>
                    {trip.name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {(pagination.totalPages > 1 || page > 1) && (
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}
            className="font-semibold text-[#FEBB02] disabled:opacity-40">Trang trước</button>
          <span className="text-neutral-400">Trang {page}</span>
          <button type="button" disabled={page >= pagination.totalPages} onClick={() => setPage(page + 1)}
            className="font-semibold text-[#FEBB02] disabled:opacity-40">Trang sau</button>
        </div>
      )}
    </div>
  );
}
