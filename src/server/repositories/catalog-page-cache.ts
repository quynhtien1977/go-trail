import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { Redis } from "@upstash/redis";
import type { Page } from "@/schemas/catalog";

export type CatalogPageQuery = Pick<Page<never>["pagination"], "page" | "pageSize">;
type CachedPage<Item> = { revision: string; page: Page<Item> };
type CacheRead<Item> = { page?: Page<Item>; write: (page: Page<Item>) => Promise<void> };
export type CatalogPageCache<Query extends CatalogPageQuery, Item> = {
  read: (query: Query) => Promise<CacheRead<Item> | undefined>;
  invalidate: () => Promise<void>;
};

const PAGE_TTL_SECONDS = 60;
const REVISION_TTL_SECONDS = 3600;

function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function catalogCacheNamespace(scope: "public-catalog" | "staff-trip-options" | "staff-pickup-options",
  env: NodeJS.ProcessEnv = process.env) {
  try {
    const database = new URL(env.DATABASE_URL?.trim() ?? "");
    if (database.protocol !== "postgresql:" && database.protocol !== "postgres:") return undefined;
    const key = digest([env.VERCEL_ENV ?? env.NODE_ENV ?? "development", database.host, database.username,
      database.pathname, database.searchParams.get("schema") ?? "public"]);
    return `go-trail:${scope}:v1:${key}`;
  } catch {
    return undefined;
  }
}

function usablePage<Item>(entry: CachedPage<Item> | null, revision: string, query: CatalogPageQuery,
  validItem: (item: Item) => boolean): Page<Item> | undefined {
  if (entry?.revision !== revision) return undefined;
  const page = entry.page;
  if (page?.pagination?.page !== query.page || page.pagination.pageSize !== query.pageSize
    || !Array.isArray(page.items) || page.items.length > query.pageSize || !page.items.every(validItem)) return undefined;
  return page;
}

export function createCatalogPageCache<Query extends CatalogPageQuery, Item>(redis: Pick<Redis, "mget" | "set">,
  namespace: string, validItem: (item: Item) => boolean): CatalogPageCache<Query, Item> {
  const revisionKey = `${namespace}:revision`;
  return {
    async read(query) {
      const key = `${namespace}:page:${digest(query)}`;
      try {
        const [storedRevision, entry] = await redis.mget<[string | null, CachedPage<Item> | null]>(revisionKey, key);
        const revision = storedRevision ?? randomUUID();
        if (storedRevision === null && await redis.set(revisionKey, revision, { nx: true, ex: REVISION_TTL_SECONDS }) !== "OK") {
          return undefined;
        }
        return {
          page: usablePage(entry, revision, query, validItem),
          async write(page) {
            // A read that raced a committed edit carries its earlier revision.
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
