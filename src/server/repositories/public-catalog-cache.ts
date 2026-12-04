import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { Redis } from "@upstash/redis";
import type { z } from "zod";
import type { catalogQuerySchema, Page, TripSummaryDto } from "@/schemas/catalog";

type CatalogQuery = z.output<typeof catalogQuerySchema>;
type CatalogPage = Page<Omit<TripSummaryDto, "sale_price">>;
type CachedPage = { revision: string; page: CatalogPage };
type CacheRead = { page?: CatalogPage; write: (page: CatalogPage) => Promise<void> };
export type PublicCatalogCache = {
  read: (query: CatalogQuery) => Promise<CacheRead | undefined>;
  invalidate: () => Promise<void>;
};

const PAGE_TTL_SECONDS = 60;
const REVISION_TTL_SECONDS = 3600;

function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function publicCatalogCacheNamespace(env: NodeJS.ProcessEnv = process.env) {
  try {
    const database = new URL(env.DATABASE_URL?.trim() ?? "");
    if (database.protocol !== "postgresql:" && database.protocol !== "postgres:") return undefined;
    const key = digest([env.VERCEL_ENV ?? env.NODE_ENV ?? "development", database.host, database.username,
      database.pathname, database.searchParams.get("schema") ?? "public"]);
    return `go-trail:public-catalog:v1:${key}`;
  } catch {
    return undefined;
  }
}

function usablePage(entry: CachedPage | null, revision: string, query: CatalogQuery): CatalogPage | undefined {
  if (entry?.revision !== revision) return undefined;
  const page = entry.page;
  if (page?.pagination?.page !== query.page || page.pagination.pageSize !== query.pageSize
    || !Array.isArray(page.items) || page.items.length > query.pageSize
    || !page.items.every(trip => trip?.is_active === true && Number.isInteger(trip.trip_id) && !("sale_price" in trip))) return undefined;
  return page;
}

export function createPublicCatalogCache(redis: Pick<Redis, "mget" | "set">, namespace: string): PublicCatalogCache {
  const revisionKey = `${namespace}:revision`;
  return {
    async read(query) {
      const key = `${namespace}:page:${digest(query)}`;
      try {
        const [storedRevision, entry] = await redis.mget<[string | null, CachedPage | null]>(revisionKey, key);
        const revision = storedRevision ?? randomUUID();
        if (storedRevision === null && await redis.set(revisionKey, revision, { nx: true, ex: REVISION_TTL_SECONDS }) !== "OK") {
          return undefined;
        }
        return {
          page: usablePage(entry, revision, query),
          async write(page) {
            // A read that raced a committed edit can only write under its earlier revision.
            try { await redis.set(key, { revision, page }, { ex: PAGE_TTL_SECONDS }); }
            catch { /* The response already came from PostgreSQL. */ }
          },
        };
      } catch { return undefined; }
    },
    async invalidate() {
      try { await redis.set(revisionKey, randomUUID(), { ex: REVISION_TTL_SECONDS }); }
      catch { /* Cached catalog metadata expires independently. */ }
    },
  };
}
