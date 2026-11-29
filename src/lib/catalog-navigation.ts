import type { TripSummaryDto } from "@/schemas/catalog";

export type NavigationTrip = TripSummaryDto & { href: string };
export type TripNavigationGroup = { city: string; trips: NavigationTrip[] };

export function groupTripsForNavigation(trips: readonly TripSummaryDto[]): TripNavigationGroup[] {
  const groups = new Map<string, NavigationTrip[]>();
  for (const trip of trips) {
    if (!trip.is_active) continue;
    const items = groups.get(trip.city) ?? [];
    items.push({ ...trip, href: `/trips/${trip.trip_id}` });
    groups.set(trip.city, items);
  }
  return Array.from(groups, ([city, items]) => ({ city, trips: items }))
    .sort((left, right) => left.city.localeCompare(right.city, "vi"));
}
