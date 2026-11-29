"use client";

import { useCallback, useEffect, useState } from "react";
import type { Page, TripSummaryDto } from "@/schemas/catalog";
import { fetchPublicTrips } from "@/lib/catalog-client";

type NavigationState =
  | { phase: "loading" }
  | { phase: "ready"; data: Page<TripSummaryDto> }
  | { phase: "error" };

export function useCatalogNavigation(enabled = true, pageSize = 50) {
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [snapshot, setSnapshot] = useState<{ key: string; state: NavigationState } | null>(null);
  const key = `${page}:${pageSize}:${revision}`;
  const reload = useCallback(() => setRevision((value) => value + 1), []);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    fetchPublicTrips({ page, pageSize }, controller.signal).then(
      (data) => { if (!controller.signal.aborted) setSnapshot({ key, state: { phase: "ready", data } }); },
      () => { if (!controller.signal.aborted) setSnapshot({ key, state: { phase: "error" } }); },
    );
    return () => controller.abort();
  }, [enabled, key, page, pageSize]);

  useEffect(() => {
    if (!enabled) return;
    window.addEventListener("focus", reload);
    return () => window.removeEventListener("focus", reload);
  }, [enabled, reload]);

  const state: NavigationState = snapshot?.key === key ? snapshot.state : { phase: "loading" };
  return { state, page, setPage, reload };
}
