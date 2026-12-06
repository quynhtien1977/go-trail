"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchPublicTrips } from "@/lib/catalog-client";
import type { TripSummaryDto } from "@/schemas/catalog";

export function usePublicCatalog() {
  const [catalog, setCatalog] = useState<{ phase: "loading" | "ready" | "error"; trips: TripSummaryDto[] }>({ phase: "loading", trips: [] });
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function loadCatalog() {
      const trips = new Map<number, TripSummaryDto>();
      try {
        for (let page = 1; !controller.signal.aborted; page++) {
          const result = await fetchPublicTrips({ page, pageSize: 50 }, controller.signal);
          for (const trip of result.items) if (trip.is_active) trips.set(trip.trip_id, trip);
          if (!result.items.length || page >= result.pagination.totalPages) break;
        }
        if (!controller.signal.aborted) setCatalog({ phase: "ready", trips: [...trips.values()] });
      } catch {
        if (!controller.signal.aborted) setCatalog({ phase: "error", trips: [] });
      }
    }
    void loadCatalog();
    return () => controller.abort();
  }, [revision]);

  const onRetry = useCallback(() => {
    setCatalog({ phase: "loading", trips: [] });
    setRevision(value => value + 1);
  }, []);
  return { ...catalog, onRetry };
}
