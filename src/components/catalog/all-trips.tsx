"use client";

import { TripCatalog } from "./trip-catalog";
import { usePublicCatalog } from "./use-public-catalog";

export function AllTrips() {
  return <TripCatalog {...usePublicCatalog()} layout="grid" />;
}
