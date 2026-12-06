import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { fetchPublicTrips } from "../src/lib/catalog-client.ts";

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

const trip = (id, city, name, extra = {}) => ({
  trip_id: id, city, name, is_active: true, location_name: name,
  difficulty_level: null, tags: [], district: null, source_url: null,
  base_price: "500000", length_km: "5.00", peak_height_m: null, cover_image_url: null,
  ...extra,
});

test("navigation links use real IDs for imported and manual routes and omit retired trips", async () => {
  const { groupTripsForNavigation } = await import("../src/lib/catalog-navigation.ts");
  const rows = [trip(907, "Đồng Nai", "Tuyến mới"), trip(81, "Tây Ninh", "Bà Đen"),
    trip(2, "Đồng Nai", "Tuyến đã khóa", { is_active: false })];
  const before = structuredClone(rows);
  const groups = groupTripsForNavigation(rows);
  assert.deepEqual(groups.map(group => [group.city, group.trips.map(item => [item.name, item.href])]), [
    ["Đồng Nai", [["Tuyến mới", "/trips/907"]]], ["Tây Ninh", [["Bà Đen", "/trips/81"]]],
  ]);
  assert.deepEqual(rows, before);
  assert.deepEqual(groupTripsForNavigation([]), []);
  assert.deepEqual(groupTripsForNavigation([trip(81, "Tây Ninh", "Bà Đen", { is_active: false })]), []);
});

test("navigation requests API pagination and passes cancellation so obsolete responses can be discarded", async () => {
  const controller = new AbortController();
  const page = { items: [trip(907, "Lào Cai", "Tuyến ở trang hai")],
    pagination: { page: 2, pageSize: 10, totalItems: 11, totalPages: 2 } };
  let call;
  globalThis.fetch = async (url, init) => {
    call = { url, init };
    return Response.json({ data: page });
  };
  assert.deepEqual(await fetchPublicTrips({ page: 2, pageSize: 10 }, controller.signal), page);
  assert.equal(call.url, "/api/trips?page=2&pageSize=10");
  assert.equal(call.init.signal, controller.signal);
  assert.equal(call.init.cache, "no-store");
});

test("a failed navigation read surfaces the server error instead of returning a built-in catalog", async () => {
  globalThis.fetch = async () => Response.json({ error: { code: "INTERNAL_ERROR", message: "Catalog unavailable" } }, { status: 503 });
  await assert.rejects(fetchPublicTrips(), /Catalog unavailable/);
});
