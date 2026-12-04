import "server-only";
import type { Redis } from "@upstash/redis";
import type { z } from "zod";
import type { catalogQuerySchema, TripSummaryDto } from "@/schemas/catalog";
import { catalogCacheNamespace, createCatalogPageCache, type CatalogPageCache } from "./catalog-page-cache";

type CatalogQuery = z.output<typeof catalogQuerySchema>;
type PublicTrip = Omit<TripSummaryDto, "sale_price">;
export type PublicCatalogCache = CatalogPageCache<CatalogQuery, PublicTrip>;

export function publicCatalogCacheNamespace(env: NodeJS.ProcessEnv = process.env) {
  return catalogCacheNamespace("public-catalog", env);
}

export function createPublicCatalogCache(redis: Pick<Redis, "mget" | "set">, namespace: string): PublicCatalogCache {
  return createCatalogPageCache(redis, namespace,
    trip => trip?.is_active === true && Number.isInteger(trip.trip_id) && !("sale_price" in trip));
}
