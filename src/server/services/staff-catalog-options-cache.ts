import "server-only";
import type { z } from "zod";
import type { catalogQuerySchema, pageQuerySchema, PickupDto, TripSummaryDto } from "@/schemas/catalog";
import { getAuthRedis } from "@/server/auth/redis";
import { catalogCacheNamespace, createCatalogPageCache, type CatalogPageCache, type CatalogPageQuery } from "@/server/repositories/catalog-page-cache";

export type StaffTripOptionsCache = CatalogPageCache<z.output<typeof catalogQuerySchema>, TripSummaryDto>;
export type StaffPickupOptionsCache = CatalogPageCache<z.output<typeof pageQuerySchema>, PickupDto>;

function configuredCache<Query extends CatalogPageQuery, Item>(namespace: string | undefined, validItem: (item: Item) => boolean) {
  if (!namespace) return undefined;
  try { return createCatalogPageCache<Query, Item>(getAuthRedis(), namespace, validItem); }
  catch { return undefined; }
}

export function staffTripOptionsCache(): StaffTripOptionsCache | undefined {
  return configuredCache(catalogCacheNamespace("staff-trip-options"),
    trip => Number.isInteger(trip?.trip_id) && typeof trip.is_active === "boolean" && !("sale_price" in trip));
}

export function staffPickupOptionsCache(tripId: number): StaffPickupOptionsCache | undefined {
  const namespace = catalogCacheNamespace("staff-pickup-options");
  return configuredCache(namespace && `${namespace}:${tripId}`,
    pickup => pickup?.trip_id === tripId && Number.isInteger(pickup.pickup_id) && typeof pickup.is_active === "boolean");
}
