import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { encode } from "next-auth/jwt";
import { createTestDatabase } from "../helpers/test-database.mjs";

// Signed fixture sessions exercise real handlers with Redis absent or the isolated REST double.
// DB URLs, session cookies, hashes, secrets and child-server output stay private.
const withRedis = process.argv.includes("--redis");
const database = await createTestDatabase();
const lease = createServer();
lease.listen(0, "127.0.0.1");
await once(lease, "listening");
const port = lease.address().port;
await new Promise((resolve) => lease.close(resolve));
const base = `http://127.0.0.1:${port}`;
const origin = `https://localhost:${port}`;
const secret = randomBytes(32).toString("hex");
const actors = new Map();
const input = { name: "HTTP catalog fixture", city: "Tây Ninh", location_name: "Núi tham khảo",
  length_km: "8.50", base_price: "500000", description: "Dữ liệu cô lập.", schedule_content: "Đón khách → trekking → trở về." };
let child;
let redisMessageId = 0;

async function setRedisUnavailable(unavailable) {
  const id = ++redisMessageId;
  const pending = once(child, "message", { signal: AbortSignal.timeout(5000) });
  child.send({ type: "test-redis-availability", id, unavailable });
  const [reply] = await pending;
  assert.deepEqual(reply, { type: "test-redis-availability-ack", id });
}

async function cookie(actor, claims = {}) {
  const token = await encode({ secret, maxAge: 8 * 60 * 60, token: { sub: String(actor.user_id), role: actor.role,
    auth_version: actor.auth_version, authenticated_at: Math.floor(Date.now() / 1000), ...claims } });
  return `__Secure-next-auth.session-token=${token}`;
}
async function request(path, options = {}, actor, claims) {
  const headers = new Headers(options.headers);
  if (actor) headers.set("cookie", await cookie(actor, claims));
  if (options.method && options.method !== "GET" && !headers.has("origin")) headers.set("origin", origin);
  if (options.body) headers.set("content-type", "application/json");
  const response = await fetch(base + path, { ...options, headers, redirect: "manual" });
  if (!response.headers.get("content-type")?.includes("application/json")) {
    await response.text(); // Do not dump framework HTML on an unexpected status.
    return { response, body: {} };
  }
  return { response, body: await response.json() };
}
function check(result, status, code) {
  assert.equal(result.response.status, status);
  assert.equal(result.response.headers.get("cache-control"), "private, no-store");
  if (code) assert.equal(result.body.error.code, code);
}

async function verifyStaffOptionsCache(admin, manager) {
  const tripsPath = "/api/staff/trips?q=Lookup&view=options&pageSize=1";
  async function readOptions(path, actor = manager) {
    const result = await request(path, {}, actor);
    check(result, 200);
    return result.body.data;
  }
  async function change(path, method, body) {
    const result = await request(path, { method, ...(body && { body: JSON.stringify(body) }) }, admin);
    check(result, method === "POST" ? 201 : 200);
    return result.body.data;
  }

  assert.deepEqual((await readOptions(tripsPath)).items, []);
  const first = await change("/api/staff/trips", "POST", { ...input, name: "Lookup first" });
  const second = await change("/api/staff/trips", "POST", { ...input, name: "Lookup second" });
  const firstPath = `/api/staff/trips/${first.trip_id}`;
  const picksPath = `${firstPath}/pickups?view=options&pageSize=1`;
  const otherPicksPath = `/api/staff/trips/${second.trip_id}/pickups?view=options&pageSize=1`;
  assert.equal((await readOptions(tripsPath, admin)).pagination.totalItems, 2);
  assert.equal((await readOptions(`${tripsPath}&page=2`)).items[0].trip_id, second.trip_id);
  assert.deepEqual((await readOptions(picksPath)).items, []);
  assert.deepEqual((await readOptions(otherPicksPath)).items, []);
  const pickup = await change(`${firstPath}/pickups`, "POST", { name: "Điểm đón A", address: "Tây Ninh" });
  const other = await change(`/api/staff/trips/${second.trip_id}/pickups`, "POST", { name: "Điểm đón B", address: "Đồng Nai" });
  assert.equal((await readOptions(picksPath)).items[0].pickup_id, pickup.pickup_id);
  assert.equal((await readOptions(otherPicksPath)).items[0].pickup_id, other.pickup_id);

  // Direct fixture writes let us distinguish a cache hit from a database read.
  await database.client.trip.update({ where: { trip_id: first.trip_id }, data: { name: "Lookup database" } });
  await database.client.pickupPoint.update({ where: { pickup_id: pickup.pickup_id }, data: { name: "Điểm đón trong DB" } });
  assert.equal((await readOptions(tripsPath)).items[0].name, first.name);
  assert.equal((await readOptions(picksPath)).items[0].name, pickup.name);
  assert.equal((await readOptions(tripsPath.replace("&view=options", ""))).items[0].name, "Lookup database");
  assert.equal((await readOptions(`${firstPath}/pickups`)).items[0].name, "Điểm đón trong DB");

  for (const path of [tripsPath, picksPath]) {
    check(await request(path), 401, "UNAUTHENTICATED");
    for (const role of ["Customer", "Leader", "HRMgr"]) check(await request(path, {}, actors.get(role)), 403, "FORBIDDEN");
    check(await request(path, {}, actors.get("Customer"), { role: "Admin" }), 403, "FORBIDDEN");
    check(await request(path, {}, { ...manager, auth_version: manager.auth_version - 1 }), 401, "UNAUTHENTICATED");
  }
  check(await request("/api/trips?view=options"), 422, "INVALID_INPUT");
  check(await request(`/api/trips/${first.trip_id}/pickups?view=options`), 422, "INVALID_INPUT");

  await setRedisUnavailable(true);
  assert.equal((await readOptions(tripsPath)).items[0].name, "Lookup database");
  assert.equal((await readOptions(picksPath)).items[0].name, "Điểm đón trong DB");
  await setRedisUnavailable(false);
  await change(firstPath, "PATCH", { name: "Lookup edited" });
  await change(`${firstPath}/pickups/${pickup.pickup_id}`, "PATCH", { name: "Điểm đón đã sửa" });
  assert.equal((await readOptions(tripsPath)).items[0].name, "Lookup edited");
  assert.equal((await readOptions(picksPath, admin)).items[0].name, "Điểm đón đã sửa");
  assert.equal((await readOptions(otherPicksPath)).items[0].name, other.name);

  await change(`/api/admin/promotions/trips/${first.trip_id}`, "PATCH", { base_price: "570000" });
  assert.equal((await readOptions(tripsPath)).items[0].base_price, "570000");
  await change(`${firstPath}/pickups/${pickup.pickup_id}`, "DELETE");
  await change(firstPath, "DELETE");
  assert.equal((await readOptions(picksPath)).items[0].is_active, false);
  assert.equal((await readOptions(tripsPath)).items[0].is_active, false);
  assert.equal((await readOptions(`/api/trips?q=Lookup&pageSize=1`)).items[0].trip_id, second.trip_id);
  console.log("PASS: staff option cache isolates trip/pagination/public data, rejects unauthorized warm reads and refreshes on edits and retirement.");
}

try {
  for (const role of ["RouteMgr", "Admin", "Customer", "Leader", "HRMgr"]) {
    const user = await database.client.user.create({ data: { email: `${role}@http-catalog.example.test`,
      password_hash: "unused-fixture-hash", full_name: role, phone: "0901234567", role } });
    actors.set(role, { user_id: user.user_id, role, auth_version: 0 });
  }
  child = spawn(process.execPath, ["--import", "./tests/helpers/preload-redis.mjs",
    "node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", String(port)], {
    env: { ...process.env, NODE_ENV: "production", DATABASE_URL: database.connectionString,
      DIRECT_URL: database.connectionString, AUTH_SECRET: secret, NEXTAUTH_URL: origin,
      UPSTASH_REDIS_REST_URL: "", UPSTASH_REDIS_REST_TOKEN: "", GO_TRAIL_MOCK_REDIS: withRedis ? "1" : "" },
    stdio: ["ignore", "pipe", "pipe", "ipc"], windowsHide: true,
  });
  child.stdout.resume(); child.stderr.resume();
  child.on("error", () => {});
  let ready = false;
  for (let attempt = 0; attempt < 150; attempt++) {
    if (child.exitCode !== null) throw new Error("Catalog smoke server stopped; provider output suppressed.");
    try { if ((await fetch(base + "/api/account/me", { signal: AbortSignal.timeout(2000) })).status === 401) { ready = true; break; } } catch {}
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert.ok(ready, "Catalog smoke server did not become ready.");
  const empty = await request("/api/trips");
  check(empty, 200);
  assert.deepEqual(empty.body.data.items, []);
  const manager = actors.get("RouteMgr"), admin = actors.get("Admin");
  const created = await request("/api/staff/trips", { method: "POST", body: JSON.stringify(input) }, manager);
  check(created, 201);
  const trip = created.body.data;
  assert.equal(trip.base_price, "500000");
  assert.equal(trip.length_km, "8.50");
  assert.deepEqual(trip.media, []);
  assert.equal(trip.cover_image_url, null);
  assert.deepEqual(trip.tags, []);
  assert.equal(trip.difficulty_level, null);
  check(await request(`/api/trips/${trip.trip_id}`), 200);
  const catalogPath = "/api/trips?q=HTTP&pageSize=1";
  const list = await request(catalogPath);
  check(list, 200);
  assert.equal(list.body.data.pagination.totalItems, 1);
  assert.equal("schedule_content" in list.body.data.items[0], false);
  assert.equal((await request("/api/trips")).body.data.pagination.totalItems, 1);
  if (withRedis) {
    const changedName = "HTTP fixture changed at the database";
    await database.client.trip.update({ where: { trip_id: trip.trip_id }, data: { name: changedName } });
    assert.equal((await request(catalogPath)).body.data.items[0].name, input.name, "a warm public request uses the cached page");
    await setRedisUnavailable(true);
    assert.equal((await request(catalogPath)).body.data.items[0].name, changedName, "catalog falls back to PostgreSQL when Redis fails");
    await setRedisUnavailable(false);
  }
  console.log(`PASS: guest catalog, filters/pagination and metadata creation with Redis ${withRedis ? "cache and outage fallback" : "absent"}.`);

  check(await request("/api/staff/trips", { method: "POST", body: JSON.stringify(input) }), 401, "UNAUTHENTICATED");
  for (const role of ["Customer", "Leader", "HRMgr"]) {
    check(await request("/api/staff/trips", {}, actors.get(role)), 403, "FORBIDDEN");
    check(await request("/api/staff/trips", { method: "POST", body: JSON.stringify(input) }, actors.get(role)), 403, "FORBIDDEN");
  }
  check(await request("/api/staff/trips", {}, actors.get("Customer"), { role: "Admin" }), 403, "FORBIDDEN");
  check(await request("/api/staff/trips", {}, admin), 200);
  check(await request(`/api/staff/trips/${trip.trip_id}`, { method: "PATCH", headers: { origin: "https://foreign.example.test" },
    body: JSON.stringify({ name: "Rejected" }) }, manager), 403, "FORBIDDEN");
  console.log("PASS: all roles, signed spoofed role and foreign-Origin writes are rejected by real server handlers.");

  check(await request(`/api/staff/trips/${trip.trip_id}`, { method: "PATCH",
    body: JSON.stringify({ difficulty_level: "99" }) }, admin), 422, "INVALID_INPUT");
  const metadata = { tags: ["Trekking rừng suối", "Đỉnh La Bàn"], difficulty_level: "2" };
  const updated = await request(`/api/staff/trips/${trip.trip_id}`, { method: "PATCH",
    body: JSON.stringify({ name: input.name, base_price: "650000", ...metadata }) }, admin);
  check(updated, 200);
  assert.equal(updated.body.data.base_price, "650000");
  const refreshed = await request(catalogPath);
  const detail = await request(`/api/trips/${trip.trip_id}`);
  check(refreshed, 200);
  check(detail, 200);
  for (const data of [updated.body.data, refreshed.body.data.items[0], detail.body.data]) {
    assert.deepEqual(data.tags, metadata.tags);
    assert.equal(data.difficulty_level, metadata.difficulty_level);
  }
  assert.equal(await database.client.auditLog.count({ where: { action: "TripPriceChanged" } }), 1);
  const pickupResult = await request(`/api/staff/trips/${trip.trip_id}/pickups`, { method: "POST", body: JSON.stringify({ name: "Điểm đón", address: "Địa chỉ tham khảo" }) }, manager);
  check(pickupResult, 201);
  const pickup = pickupResult.body.data;
  check(await request(`/api/staff/trips/${trip.trip_id}/pickups/${pickup.pickup_id}`, { method: "DELETE" }, manager), 200);
  assert.equal((await request(`/api/trips/${trip.trip_id}/pickups`)).body.data.pagination.totalItems, 0);
  assert.equal((await request(`/api/staff/trips/${trip.trip_id}/pickups`, {}, manager)).body.data.pagination.totalItems, 1);
  check(await request(`/api/staff/trips/${trip.trip_id}/pickups/${pickup.pickup_id}`, { method: "PATCH", body: JSON.stringify({ is_active: true }) }, admin), 200);
  console.log("PASS: Admin price edit has durable audit; pickup soft-delete/restoration preserves records and public visibility.");

  const departureData = { trip_id: trip.trip_id, departure_date: new Date("2030-01-01T22:00:00Z"), booking_deadline: new Date("2029-12-31"), min_passengers: 6, status: "Open" };
  await database.client.departure.create({ data: { ...departureData, price_override: "750000" } });
  await database.client.departure.create({ data: { ...departureData, is_demo: true } });
  await database.client.departure.create({ data: { ...departureData, status: "Draft" } });
  await database.client.departure.create({ data: { ...departureData, booking_deadline: new Date("2020-01-01") } });
  const departures = await request(`/api/trips/${trip.trip_id}/departures`);
  check(departures, 200);
  assert.equal(departures.body.data.pagination.totalItems, 1);
  assert.equal(departures.body.data.items[0].price, "750000");
  assert.equal("is_demo" in departures.body.data.items[0], false);
  console.log("PASS: actual public departure route excludes demo, non-Open and expired rows and returns UTC/effective price.");

  const promotionPath = `/api/admin/promotions/trips/${trip.trip_id}`;
  const sale = { price: "590000", starts_at: new Date(Date.now() - 60000).toISOString(),
    ends_at: new Date(Date.now() + 600000).toISOString() };
  assert.equal((await request(catalogPath)).body.data.items[0].sale_price, undefined);
  check(await request(promotionPath, { method: "PATCH", body: JSON.stringify({ fare_sale: sale }) }, admin), 200);
  assert.equal((await request(catalogPath)).body.data.items[0].sale_price, "590000");
  check(await request(promotionPath, { method: "PATCH", body: JSON.stringify({ base_price: "680000", fare_sale: { ...sale, price: "530000" } }) }, admin), 200);
  const edited = (await request(catalogPath)).body.data.items[0];
  assert.equal(edited.base_price, "680000");
  assert.equal(edited.sale_price, "530000");
  check(await request(promotionPath, { method: "PATCH", body: JSON.stringify({ fare_sale: null }) }, admin), 200);
  assert.equal((await request(catalogPath)).body.data.items[0].sale_price, undefined);
  console.log("PASS: Admin promotion writes change the next public price, including the base fare and sale removal.");

  for (const path of ["/api/trips?page=1&page=2", "/api/trips?include_demo=true", "/api/trips/2147483648"]) check(await request(path), 422, "INVALID_INPUT");
  check(await request("/api/trips/99999"), 404, "NOT_FOUND");
  for (const body of [{ base_price: "-1" }, { source_url: "https://attacker.test" }, {}]) {
    check(await request(`/api/staff/trips/${trip.trip_id}`, { method: "PATCH", body: JSON.stringify(body) }, manager), 422, "INVALID_INPUT");
  }
  check(await request("/api/staff/trips", { method: "POST", body: JSON.stringify({ ...input, description: "x".repeat(65536) }) }, manager), 413, "INVALID_INPUT");
  check(await request(`/api/staff/trips/${trip.trip_id}`, { method: "DELETE" }, manager), 200);
  for (const path of [`/api/trips/${trip.trip_id}`, `/api/trips/${trip.trip_id}/pickups`, `/api/trips/${trip.trip_id}/departures`]) {
    check(await request(path), 404, "NOT_FOUND");
  }
  assert.equal((await request("/api/trips")).body.data.pagination.totalItems, 0);
  assert.equal((await request("/api/staff/trips", {}, manager)).body.data.pagination.totalItems, 1);
  check(await request(`/api/staff/trips/${trip.trip_id}`, { method: "DELETE" }, manager), 200);
  assert.equal(await database.client.auditLog.count({ where: { action: "TripAvailabilityChanged" } }), 1);
  assert.equal(await database.client.departure.count({ where: { trip_id: trip.trip_id } }), 4);
  check(await request(`/api/staff/trips/${trip.trip_id}`, { method: "PATCH", body: JSON.stringify({ is_active: true }) }, admin), 200);
  check(await request(`/api/trips/${trip.trip_id}`), 200);
  console.log("PASS: trip retirement hides all public entry points, preserves existing departures and can be restored without duplicate retirement audit.");
  await database.client.user.update({ where: { user_id: manager.user_id }, data: { status: "Locked", auth_version: { increment: 1 } } });
  check(await request("/api/staff/trips", {}, manager), 401, "UNAUTHENTICATED");
  await database.client.user.update({ where: { user_id: manager.user_id }, data: { status: "Active" } });
  check(await request("/api/staff/trips", {}, manager), 401, "UNAUTHENTICATED");
  check(await request("/api/staff/trips", {}, { ...manager, auth_version: 1 }), 200);
  console.log("PASS: malformed queries/IDs/body limits/provenance injection and Locked/revoked sessions honor existing error contracts.");

  if (withRedis) {
    await verifyStaffOptionsCache(admin, { ...manager, auth_version: 1 });
    // Media fixtures are written directly, so exercise the database read for this case.
    await setRedisUnavailable(true);
  }
  const hash = "a".repeat(64), mediaUrl = `https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/gotrail-media/trips/assets/${hash}.jpg`;
  for (const placement of ["Schedule", "Highlight", "Hero", "Cover"]) {
    await database.client.tripMedia.create({ data: { trip_id: trip.trip_id, placement, sort_order: 0,
      source_url: "https://gotrail.vn/wp-content/uploads/fixture.jpg", storage_url: mediaUrl,
      content_sha256: hash, alt_text: "Fixture image", title: placement === "Highlight" ? "Highlight fixture" : null } });
  }
  const detailMedia = await request(`/api/trips/${trip.trip_id}`);
  check(detailMedia, 200);
  assert.deepEqual(detailMedia.body.data.media.map(row => row.placement), ["Cover", "Hero", "Highlight", "Schedule"]);
  assert.equal(detailMedia.body.data.media[2].body, null);
  assert.equal(detailMedia.body.data.cover_image_url, mediaUrl);
  assert.equal("content_sha256" in detailMedia.body.data.media[0], false);
  assert.equal("source_url" in detailMedia.body.data.media[0], false);
  assert.equal((await request("/api/trips")).body.data.items[0].cover_image_url, mediaUrl);
  await database.client.tripMedia.updateMany({ where: { trip_id: trip.trip_id }, data: { is_active: false } });
  assert.deepEqual((await request(`/api/trips/${trip.trip_id}`)).body.data.media, []);
  assert.equal((await request("/api/trips")).body.data.items[0].cover_image_url, null);
  console.log("PASS: public media DTO orders all four placements, supports missing descriptions and hides inactive media/source hashes.");
} finally {
  if (child && child.exitCode === null) { child.kill(); await once(child, "exit"); }
  await database.close();
}
