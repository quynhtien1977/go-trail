import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { catalogQuerySchema } from "../src/schemas/catalog.ts";
import { getAuthRedis } from "../src/server/auth/redis.ts";
import { createPublicCatalogCache, publicCatalogCacheNamespace } from "../src/server/repositories/public-catalog-cache.ts";
import { mockRedisRest } from "./helpers/test-redis.mjs";

const query = catalogQuerySchema.parse({ q: " Núi ", city: "Tây Ninh", pageSize: "1" });
const page = { items: [{ trip_id: 1, is_active: true, name: "Núi A" }],
  pagination: { page: 1, pageSize: 1, totalItems: 2, totalPages: 2 } };

function fixture(t) {
  const store = mockRedisRest();
  t.after(() => { store.reset(); store.close(); });
  const namespace = `go-trail:test:catalog:${randomUUID()}`;
  return { store, namespace, cache: createPublicCatalogCache(getAuthRedis(), namespace) };
}

test("public catalog Redis entries isolate filters and pages, with one warm read and a finite TTL", async t => {
  const { cache, store, namespace } = fixture(t);
  const cold = await cache.read(query);
  assert.equal(cold.page, undefined);
  await cold.write(page);

  const before = store.calls;
  assert.deepEqual((await cache.read(catalogQuerySchema.parse({ q: "Núi", city: "Tây Ninh", pageSize: "1", page: "1" }))).page, page);
  assert.equal(store.calls - before, 1);
  for (const input of [{ q: "Sông" }, { city: "Đồng Nai" }, { page: "2" }, { pageSize: "2" }]) {
    assert.equal((await cache.read(catalogQuerySchema.parse({ q: "Núi", city: "Tây Ninh", pageSize: "1", ...input }))).page, undefined);
  }
  const [, entry] = [...store.strings.entries()].find(([key]) => key.startsWith(`${namespace}:page:`));
  assert.ok(entry.expiresAt > Date.now() && entry.expiresAt <= Date.now() + 60000);
  entry.expiresAt = 0;
  assert.equal((await cache.read(query)).page, undefined);
});

test("catalog invalidation rejects an old fill even if its request completes after the edit", async t => {
  const { cache } = fixture(t);
  const old = await cache.read(query);
  await cache.invalidate();
  await old.write(page);
  const fresh = await cache.read(query);
  assert.equal(fresh.page, undefined);
  const edited = { ...page, items: [{ ...page.items[0], name: "Núi đổi tên" }] };
  await fresh.write(edited);
  assert.deepEqual((await cache.read(query)).page, edited);
});

test("Redis read, fill and invalidation failures allow catalog work to complete", async t => {
  const { cache, store } = fixture(t);
  const cold = await cache.read(query);
  store.setUnavailable(true);
  assert.equal(await cache.read(query), undefined);
  await cold.write(page);
  await cache.invalidate();
  store.setUnavailable(false);
  assert.equal((await cache.read(query)).page, undefined);
});

test("catalog namespaces isolate databases and environments without depending on credentials", () => {
  const a = { NODE_ENV: "production", DATABASE_URL: "postgres://tenant-a:first@shared.example.test:5432/go_trail" };
  const b = { ...a, DATABASE_URL: "postgres://tenant-b:first@shared.example.test:5432/go_trail" };
  const replacement = { ...a, DATABASE_URL: "postgres://tenant-a:second@shared.example.test:5432/go_trail" };
  const namespace = publicCatalogCacheNamespace(a);
  assert.notEqual(namespace, publicCatalogCacheNamespace(b));
  assert.notEqual(namespace, publicCatalogCacheNamespace({ ...a, VERCEL_ENV: "preview" }));
  assert.equal(namespace, publicCatalogCacheNamespace(replacement));
  assert.equal(publicCatalogCacheNamespace({}), undefined);
});
