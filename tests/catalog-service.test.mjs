import assert from "node:assert/strict";
import { before, beforeEach, after, test } from "node:test";
import { createTestDatabase } from "./helpers/test-database.mjs";
import { readCustomerInvoice } from "../src/server/services/account-data.ts";
import { patchTripPromotion } from "../src/server/services/promotions.ts";
import { listPublicTrips, readPublicTrip, listPublicPickups, listPublicDepartures,
  listManagedTrips, readManagedTrip, listManagedPickups, createTrip, updateTrip,
  createPickup, updatePickup } from "../src/server/services/catalog.ts";

let database, db, manager, admin, others;
const input = { name: "Núi Bà Đen", city: "Tây Ninh", location_name: "Núi Bà Đen", length_km: "8.50",
  base_price: "500000", description: "Tuyến tham khảo.", schedule_content: "Đón khách → trekking → trở về." };
before(async () => { database = await createTestDatabase(); db = database.client; });
beforeEach(async () => {
  await database.sql.exec("TRUNCATE users, trips, vehicles RESTART IDENTITY CASCADE");
  const actors = [];
  for (const role of ["RouteMgr", "Admin", "Customer", "Leader", "HRMgr"]) {
    const user = await db.user.create({ data: { email: `${role}@catalog.example.test`, password_hash: "unused-test-hash",
      full_name: role, phone: "0901234567", role } });
    actors.push({ user_id: user.user_id, role, auth_version: 0 });
  }
  [manager, admin, ...others] = actors;
});
after(async () => { await database?.close(); });

test("RouteMgr/Admin create and read trips with decimal DTOs, immutable provenance and safe price audit", async () => {
  const created = await createTrip(db, manager, { ...input, peak_height_m: null, difficulty_level: null });
  assert.equal(created.base_price, "500000");
  assert.equal(created.length_km, "8.50");
  assert.equal(created.peak_height_m, null);
  assert.equal(created.district, null);
  assert.equal(created.source_url, null);
  assert.deepEqual(created.tags, []);
  assert.equal(created.difficulty_level, null);
  assert.deepEqual(await readPublicTrip(db, created.trip_id), created);
  assert.deepEqual(await readManagedTrip(db, admin, created.trip_id), created);
  const log = await db.auditLog.findFirst();
  assert.equal(log.action, "TripCreated");
  assert.equal(log.table_name, "trips");
  assert.deepEqual(JSON.parse(log.description), { action: "TripCreated", record_id: created.trip_id, base_price: "500000" });
  assert.ok(!JSON.stringify(created).includes("password"));
});

test("every unauthorized role, spoofed role, Locked user and revoked version is rejected inside catalog service", async () => {
  for (const actor of others) {
    await assert.rejects(createTrip(db, { ...actor, role: "Admin" }, input), { code: "FORBIDDEN", status: 403 });
    await assert.rejects(listManagedTrips(db, actor), { code: "FORBIDDEN" });
  }
  await assert.rejects(createTrip(db, null, input), { code: "UNAUTHENTICATED" });
  await db.user.update({ where: { user_id: manager.user_id }, data: { status: "Locked" } });
  await assert.rejects(createTrip(db, manager, input), { code: "UNAUTHENTICATED" });
  await db.user.update({ where: { user_id: admin.user_id }, data: { auth_version: 1 } });
  await assert.rejects(createTrip(db, admin, input), { code: "UNAUTHENTICATED" });
  assert.equal(await db.trip.count(), 0);
  assert.equal(await db.auditLog.count(), 0);
});

test("public and managed lists filter/paginate deterministically without leaking relations", async () => {
  for (const name of ["Bà Đen A", "Bà Đen B", "Bà Đen C"]) await createTrip(db, manager, { ...input, name });
  await createTrip(db, admin, { ...input, name: "Núi khác", city: "Đồng Nai" });
  const first = await listPublicTrips(db, { q: "bà đen", city: "tây ninh", pageSize: "2" });
  assert.deepEqual(first.pagination, { page: 1, pageSize: 2, totalItems: 3, totalPages: 2 });
  assert.deepEqual(first.items.map((row) => row.name), ["Bà Đen A", "Bà Đen B"]);
  const second = await listManagedTrips(db, manager, { q: "bà đen", city: "tây ninh", page: "2", pageSize: "2" });
  assert.deepEqual(second.items.map((row) => row.name), ["Bà Đen C"]);
  assert.equal("departures" in first.items[0], false);
  assert.equal((await listPublicTrips(db, { q: "%" })).pagination.totalItems, 0);
});

test("staff catalog option pages reuse warm data only after checking the current actor", async () => {
  const trip = await createTrip(db, manager, input);
  const pickup = await createPickup(db, manager, trip.trip_id, { name: "Điểm đón A", address: "Tây Ninh" });
  const options = { view: "options", pageSize: "1" };
  const memory = () => {
    const store = { page: undefined, reads: 0, async read() {
      store.reads++;
      return { page: store.page, async write(value) { store.page = value; } };
    } };
    return store;
  };
  const tripCache = memory(), pickupCache = memory();
  assert.equal((await listManagedTrips(db, admin, options, tripCache)).items[0].trip_id, trip.trip_id);
  assert.equal((await listManagedPickups(db, manager, trip.trip_id, options, pickupCache)).items[0].pickup_id, pickup.pickup_id);
  assert.ok(tripCache.page && pickupCache.page);

  const readTrips = actor => listManagedTrips(db, actor, options, tripCache);
  const readPickups = actor => listManagedPickups(db, actor, trip.trip_id, options, pickupCache);
  for (const read of [readTrips, readPickups]) {
    await assert.rejects(read(null), { code: "UNAUTHENTICATED" });
    for (const actor of others) await assert.rejects(read(actor), { code: "FORBIDDEN" });
    await assert.rejects(read({ ...others[0], role: "Admin" }), { code: "FORBIDDEN" });
  }
  assert.deepEqual([tripCache.reads, pickupCache.reads], [1, 1]);

  await patchTripPromotion(db, admin, trip.trip_id, { base_price: "550000" });
  assert.equal(tripCache.page.items[0].base_price, "500000");
  assert.equal((await readTrips(manager)).items[0].base_price, "550000");
  assert.equal((await readPickups(admin)).items[0].name, "Điểm đón A");
  await listManagedTrips(db, admin, {}, tripCache);
  await listManagedPickups(db, admin, trip.trip_id, {}, pickupCache);
  assert.deepEqual([tripCache.reads, pickupCache.reads], [2, 2], "management views read from PostgreSQL");

  await db.user.update({ where: { user_id: manager.user_id }, data: { status: "Locked", auth_version: { increment: 1 } } });
  for (const read of [readTrips, readPickups]) await assert.rejects(read(manager), { code: "UNAUTHENTICATED" });
  assert.deepEqual([tripCache.reads, pickupCache.reads], [2, 2]);

  await assert.rejects(listManagedTrips(db, admin, options, { async read() {
    await db.user.update({ where: { user_id: admin.user_id }, data: { auth_version: { increment: 1 } } });
    return tripCache.read();
  } }), { code: "UNAUTHENTICATED" });
});

test("city filter matches literal city names rather than interpreting LIKE wildcards", async () => {
  await createTrip(db, manager, { ...input, city: "City_Name" });
  assert.equal((await listPublicTrips(db, { city: "city_name" })).pagination.totalItems, 1);
  for (const city of ["%", "City%Name", "City\\_Name"]) {
    assert.equal((await listPublicTrips(db, { city })).pagination.totalItems, 0);
  }
});

test("PATCH preserves omitted nullable fields and import provenance; only changed price receives a price event", async () => {
  const saved = await db.trip.create({ data: { ...input, district: "Khu vực núi", difficulty_level: "Chưa xác minh",
    peak_height_m: 986, source_url: "https://gotrail.vn/bus/trail-bus-ba-den/", source_fetched_at: new Date("2026-10-11") } });
  const updated = await updateTrip(db, manager, saved.trip_id, { name: "Tên mới", base_price: "600000" });
  assert.equal(updated.district, "Khu vực núi");
  assert.equal(updated.peak_height_m, 986);
  assert.equal(updated.source_url, saved.source_url);
  assert.equal(updated.difficulty_level, null);
  assert.equal((await db.trip.findUniqueOrThrow({ where: { trip_id: saved.trip_id } })).difficulty_level, "Chưa xác minh");
  assert.equal(updated.base_price, "600000");
  const log = await db.auditLog.findFirst();
  assert.deepEqual(JSON.parse(log.description), { action: "TripPriceChanged", record_id: saved.trip_id, from: "500000", to: "600000" });
  await updateTrip(db, admin, saved.trip_id, { base_price: "600000", district: null });
  assert.equal(await db.auditLog.count(), 1);
  assert.equal((await readPublicTrip(db, saved.trip_id)).district, null);
  await assert.rejects(updateTrip(db, manager, saved.trip_id, { source_url: null }), { code: "INVALID_INPUT" });
});

test("catalog metadata is editable on manual trips and consistent across list and detail reads", async () => {
  const trip = await createTrip(db, manager, { ...input, difficulty_level: "4", tags: ["  Đường Cột Điện  ", "Dốc đá"] });
  const tripId = trip.trip_id;
  assert.deepEqual(trip.tags, ["Đường Cột Điện", "Dốc đá"]);
  assert.equal(trip.difficulty_level, "4");
  const updated = await updateTrip(db, admin, tripId, { difficulty_level: "5" });
  assert.deepEqual(updated.tags, trip.tags);
  assert.equal(updated.difficulty_level, "5");
  const [summary] = (await listPublicTrips(db)).items;
  assert.equal(summary.difficulty_level, "5");
  assert.deepEqual(summary.tags, trip.tags);
  await assert.rejects(updateTrip(db, manager, tripId, { difficulty_level: "99", tags: [] }), { status: 422 });
  assert.deepEqual(await readPublicTrip(db, tripId), updated);
  const cleared = await updateTrip(db, manager, tripId, { difficulty_level: null, tags: [] });
  assert.equal(cleared.difficulty_level, null);
  assert.deepEqual(cleared.tags, []);
});

test("catalog mutations validate all IDs and inputs even when called outside a handler", async () => {
  for (const id of [0, -1, 1.5, 2147483648]) {
    await assert.rejects(readPublicTrip(db, id), { code: "INVALID_INPUT" });
    await assert.rejects(updateTrip(db, manager, id, { name: "Tên" }), { code: "INVALID_INPUT" });
  }
  await assert.rejects(updateTrip(db, manager, 99, {}), { code: "INVALID_INPUT" });
  await assert.rejects(createTrip(db, manager, { ...input, base_price: "-1" }), { code: "INVALID_INPUT" });
  await assert.rejects(readPublicTrip(db, 99), { code: "NOT_FOUND" });
  await assert.rejects(createPickup(db, manager, 99, { name: "Điểm", address: "Địa chỉ" }), { code: "NOT_FOUND" });
});

test("pickup edits are scoped to their trip, retire without losing schedule FK and can be restored", async () => {
  const trip = await createTrip(db, manager, input);
  const other = await createTrip(db, manager, { ...input, name: "Tuyến khác" });
  const pickup = await createPickup(db, manager, trip.trip_id, { name: "Điểm đón", address: "Địa chỉ cũ" });
  const departure = await db.departure.create({ data: { trip_id: trip.trip_id, departure_date: new Date("2030-01-01"),
    booking_deadline: new Date("2029-12-31"), min_passengers: 6 } });
  const schedule = await db.departurePickup.create({ data: { departure_id: departure.departure_id, pickup_id: pickup.pickup_id,
    pickup_time: new Date("2030-01-01") } });
  await assert.rejects(updatePickup(db, manager, other.trip_id, pickup.pickup_id, { address: "Sai tuyến" }), { code: "NOT_FOUND" });
  await assert.rejects(updatePickup(db, manager, trip.trip_id, pickup.pickup_id, { trip_id: other.trip_id }), { code: "INVALID_INPUT" });
  await assert.rejects(updatePickup(db, others[2], trip.trip_id, pickup.pickup_id, { is_active: false }), { code: "FORBIDDEN" });
  const retired = await updatePickup(db, manager, trip.trip_id, pickup.pickup_id, { is_active: false });
  assert.equal(retired.is_active, false);
  assert.equal((await listPublicPickups(db, trip.trip_id)).pagination.totalItems, 0);
  assert.equal((await listManagedPickups(db, manager, trip.trip_id)).items[0].pickup_id, pickup.pickup_id);
  assert.equal((await db.departurePickup.findUnique({ where: { dep_pickup_id: schedule.dep_pickup_id } })).pickup_id, pickup.pickup_id);
  await updatePickup(db, admin, trip.trip_id, pickup.pickup_id, { is_active: true, address: "Địa chỉ mới" });
  assert.equal((await listPublicPickups(db, trip.trip_id)).items[0].address, "Địa chỉ mới");
});

test("public departures show only real Open/future/unexpired rows with effective Decimal price and UTC dates", async () => {
  const trip = await createTrip(db, manager, input);
  const now = new Date("2029-12-01T00:00:00Z");
  const common = { trip_id: trip.trip_id, departure_date: new Date("2030-01-01T22:00:00Z"), booking_deadline: new Date("2029-12-31"), min_passengers: 6 };
  const valid = await db.departure.create({ data: { ...common, status: "Open", price_override: "650000" } });
  await db.departure.create({ data: { ...common, status: "Open" } });
  const photoRoot = "https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/gotrail-media";
  const vehicle = await db.vehicle.create({ data: { plate_number: "51B-12345", vehicle_type: "Xe ghế ngồi",
    seat_count: 29, image_url: photoRoot + "/fleet/29.webp" } });
  await db.departureVehicle.create({ data: { vehicle_id: vehicle.vehicle_id, departure_id: valid.departure_id } });
  const gauze = await db.supplyItem.create({ data: { name: "Băng gạc", category: "Medical",
    unit: "gói", image_url: photoRoot + "/supplies/gauze.webp" } });
  const returned = await db.supplyItem.create({ data: { name: "Áo mưa", category: "Gear", unit: "cái" } });
  await db.supplyTransaction.createMany({ data: [
    { item_id: gauze.item_id, txn_type: "Issue", quantity: 2 },
    { item_id: gauze.item_id, txn_type: "Return", quantity: 1 },
    { item_id: returned.item_id, txn_type: "Issue", quantity: 1 },
    { item_id: returned.item_id, txn_type: "Return", quantity: 1 },
  ].map((entry, index) => ({ ...entry, departure_id: valid.departure_id, created_by_user_id: admin.user_id,
    idempotency_key: "catalog-assets-ledger-" + index, note: "Nội bộ" })) });
  for (const status of ["Draft", "Closed", "Confirmed", "Running", "Ended", "Cancelled", "Rescheduled"]) await db.departure.create({ data: { ...common, status } });
  await db.departure.create({ data: { ...common, status: "Open", is_demo: true } });
  await db.departure.create({ data: { ...common, status: "Open", booking_deadline: now } });
  await db.departure.create({ data: { ...common, status: "Open", departure_date: now, booking_deadline: now } });
  const result = await listPublicDepartures(db, trip.trip_id, { pageSize: "1" }, now);
  assert.equal(result.pagination.totalItems, 2);
  assert.equal(result.items[0].departure_id, valid.departure_id);
  assert.equal(result.items[0].price, "650000");
  assert.equal(result.items[0].departure_date, "2030-01-01T22:00:00.000Z");
  assert.deepEqual(result.items[0].equipment, {
    vehicles: [{ vehicle_type: "Xe ghế ngồi", seat_count: 29, image_url: photoRoot + "/fleet/29.webp" }],
    supplies: [{ name: "Băng gạc", image_url: photoRoot + "/supplies/gauze.webp", quantity: 1, unit: "gói" }],
  });
  const next = (await listPublicDepartures(db, trip.trip_id, { page: "2", pageSize: "1" }, now)).items[0];
  assert.equal(next.price, "500000");
  assert.deepEqual(next.equipment, { vehicles: [], supplies: [] });
  for (const key of ["invoices", "staff", "vehicles", "is_demo", "customer_id", "price_override"]) assert.equal(key in result.items[0], false);
});

test("the public catalog applies route promotions to the eligible regular fare of each departure", async () => {
  const trip = await createTrip(db, manager, input);
  const now = new Date("2029-12-01T00:00:00Z");
  const sale = { price: "450000", starts_at: now.toISOString(), ends_at: "2029-12-03T00:00:00.000Z" };
  const tiers = [{ min_seats: 2, percent: 10 }];
  const common = { trip_id: trip.trip_id, departure_date: new Date("2030-01-01"),
    booking_deadline: new Date("2029-12-31"), min_passengers: 2, status: "Open" };
  await db.departure.create({ data: { ...common, price_override: "400000" } });
  assert.equal((await listPublicTrips(db, {}, now)).items[0].sale_price, undefined);
  await db.trip.update({ where: { trip_id: trip.trip_id }, data: { fare_policy: { sale, tiers } } });
  assert.equal((await listPublicTrips(db, {}, now)).items[0].sale_price, undefined);
  await db.departure.create({ data: { ...common, price_override: "600000" } });
  const [summary] = (await listPublicTrips(db, {}, now)).items;
  assert.equal(summary.sale_price, "450000");
  assert.equal("fare_policy" in summary, false);
  assert.equal("fare_policy" in await readPublicTrip(db, trip.trip_id), false);
  assert.equal((await listPublicTrips(db, {}, new Date(sale.ends_at))).items[0].sale_price, undefined);

  const [lower, eligible] = (await listPublicDepartures(db, trip.trip_id, {}, now)).items;
  assert.equal(lower.price, "400000");
  assert.equal(lower.original_price, undefined);
  assert.equal(lower.sale, undefined);
  assert.deepEqual(lower.group_tiers, tiers);
  assert.equal(eligible.price, "450000");
  assert.equal(eligible.original_price, "600000");
  assert.deepEqual(eligible.sale, sale);
  assert.deepEqual(eligible.group_tiers, tiers);

  await updateTrip(db, manager, trip.trip_id, { base_price: "450000" });
  const updated = (await listPublicDepartures(db, trip.trip_id, {}, now)).items[1];
  assert.equal(updated.price, "600000");
  assert.equal(updated.sale, undefined);
  assert.deepEqual(updated.group_tiers, tiers);

  await db.trip.update({ where: { trip_id: trip.trip_id }, data: {
    fare_policy: { sale: { percent: 10, starts_at: sale.starts_at, ends_at: sale.ends_at }, tiers },
  } });
  assert.equal((await listPublicTrips(db, {}, now)).items[0].sale_price, "405000");
  const percentRows = (await listPublicDepartures(db, trip.trip_id, {}, now)).items;
  assert.deepEqual(percentRows.map(row => [row.original_price, row.price, row.sale?.price]),
    [["400000", "360000", "360000"], ["600000", "540000", "540000"]]);
  const window = { starts_at: new Date(+now + 60_000).toISOString(), ends_at: new Date(+now + 120_000).toISOString() };
  await db.trip.update({ where: { trip_id: trip.trip_id }, data: { fare_policy: { sale: null, tiers, tier_window: window } } });
  const groupAt = async at => (await listPublicDepartures(db, trip.trip_id, {}, new Date(at))).items[0];
  const upcoming = await groupAt(now);
  assert.equal(upcoming.group_tiers, undefined);
  assert.deepEqual(upcoming.group_offer, { ...window, tiers });
  assert.deepEqual((await groupAt(window.starts_at)).group_tiers, tiers);
  assert.equal((await groupAt(window.ends_at)).group_tiers, undefined);
});

test("a cached catalog page uses current prices at the offer boundaries and after an Admin edit", async () => {
  const trip = await createTrip(db, manager, input);
  const start = new Date("2029-12-01T00:00:00Z");
  const end = new Date("2029-12-03T00:00:00Z");
  const sale = { price: "450000", starts_at: start.toISOString(), ends_at: end.toISOString() };
  await db.departure.create({ data: { trip_id: trip.trip_id, departure_date: new Date("2030-01-01"),
    booking_deadline: new Date("2029-12-31"), min_passengers: 2, status: "Open" } });
  await patchTripPromotion(db, admin, trip.trip_id, { fare_sale: sale });

  let storedPage;
  let pageCounts = 0;
  const observed = db.$extends({ query: { trip: {
    count({ args, query }) { pageCounts++; return query(args); },
  } } });
  const cache = { async read() { return { page: storedPage, async write(value) { storedPage = value; } }; } };
  const visit = async (time) => (await listPublicTrips(observed, {}, time, cache)).items[0];

  assert.equal((await visit(new Date(+start - 1))).sale_price, undefined);
  assert.equal(storedPage?.items[0].trip_id, trip.trip_id, "the public listing is stored on a cache miss");
  assert.equal((await visit(start)).sale_price, "450000");
  await patchTripPromotion(db, admin, trip.trip_id, { base_price: "600000", fare_sale: { ...sale, price: "420000" } });
  const afterEdit = await visit(new Date(+start + 1));
  assert.equal(afterEdit.base_price, "600000");
  assert.equal(afterEdit.sale_price, "420000");
  assert.equal((await visit(new Date(+end - 1))).sale_price, "420000");
  assert.equal((await visit(end)).sale_price, undefined);
  assert.equal(storedPage.items[0].sale_price, undefined, "the time-dependent price is not in the cached page");
  assert.equal(pageCounts, 1, "warm requests skip the catalog count");

  await updateTrip(db, manager, trip.trip_id, { is_active: false });
  const locked = await listPublicTrips(observed, {}, end, cache);
  assert.deepEqual(locked.items, []);
  assert.equal(locked.pagination.totalItems, 0);
});

test("trip/price changes roll back if durable audit recording fails", async () => {
  const trip = await createTrip(db, manager, input);
  await database.sql.exec(`CREATE FUNCTION reject_catalog_audit() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.table_name = 'trips' THEN RAISE EXCEPTION 'isolated audit failure'; END IF; RETURN NEW; END $$;
    CREATE TRIGGER reject_catalog_audit BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION reject_catalog_audit();`);
  try {
    await assert.rejects(updateTrip(db, manager, trip.trip_id, { base_price: "700000" }));
    await assert.rejects(updateTrip(db, manager, trip.trip_id, { is_active: false }));
    await assert.rejects(createTrip(db, manager, { ...input, name: "Rollback" }));
    assert.equal((await readPublicTrip(db, trip.trip_id)).base_price, "500000");
    assert.equal(await db.trip.count(), 1);
    assert.equal(await db.auditLog.count(), 1);
  } finally { await database.sql.exec("DROP TRIGGER reject_catalog_audit ON audit_logs; DROP FUNCTION reject_catalog_audit();"); }
});

test("archiving a trip hides every public entry while preserving old departures/pickups and supports restoration", async () => {
  const trip = await createTrip(db, manager, input);
  const pickup = await createPickup(db, manager, trip.trip_id, { name: "Điểm đón", address: "Địa chỉ" });
  const departure = await db.departure.create({ data: { trip_id: trip.trip_id, departure_date: new Date("2030-01-01"),
    booking_deadline: new Date("2029-12-31"), min_passengers: 6, status: "Open" } });
  const scheduledPickup = await db.departurePickup.create({ data: { departure_id: departure.departure_id,
    pickup_id: pickup.pickup_id, pickup_time: new Date("2030-01-01") } });
  const vehicle = await db.vehicle.create({ data: { plate_number: "ARCHIVE-FIXTURE", vehicle_type: "Fixture", seat_count: 1 } });
  const seat = await db.vehicleSeat.create({ data: { vehicle_id: vehicle.vehicle_id, seat_name: "A1", floor_level: 1, x_position: 0, y_position: 0 } });
  const assignment = await db.departureVehicle.create({ data: { departure_id: departure.departure_id, vehicle_id: vehicle.vehicle_id } });
  const invoice = await db.invoice.create({ data: { customer_id: others[0].user_id, departure_id: departure.departure_id,
    payment_code: "ARCHIVE_FIXTURE", total_amount: "500000", status: "Paid", expires_at: new Date("2029-12-31") } });
  const departureSeat = await db.departureSeat.create({ data: { dep_vehicle_id: assignment.dep_vehicle_id,
    seat_id: seat.seat_id, status: "Sold", invoice_id: invoice.invoice_id } });
  const ticket = await db.invoiceDetail.create({ data: { invoice_id: invoice.invoice_id, dep_seat_id: departureSeat.dep_seat_id,
    dep_pickup_id: scheduledPickup.dep_pickup_id, passenger_name: "Fixture Customer", passenger_phone: "0901234567",
    emergency_contact: "Fixture", health_declaration: true, unit_price: "500000", status: "Valid", ticket_code: "ARCHIVE_TICKET" } });
  await updateTrip(db, manager, trip.trip_id, { base_price: "700000" });
  const locked = await updateTrip(db, manager, trip.trip_id, { is_active: false });
  assert.equal(locked.is_active, false);
  assert.equal((await listPublicTrips(db)).pagination.totalItems, 0);
  for (const read of [() => readPublicTrip(db, trip.trip_id), () => listPublicPickups(db, trip.trip_id),
    () => listPublicDepartures(db, trip.trip_id)]) await assert.rejects(read(), { code: "NOT_FOUND" });
  assert.equal((await listManagedTrips(db, admin)).items[0].is_active, false);
  assert.equal((await readManagedTrip(db, manager, trip.trip_id)).trip_id, trip.trip_id);
  assert.equal((await listManagedPickups(db, manager, trip.trip_id)).items[0].pickup_id, pickup.pickup_id);
  assert.equal((await db.departure.findUnique({ where: { departure_id: departure.departure_id } })).status, "Open");
  assert.deepEqual(await db.invoice.findUnique({ where: { invoice_id: invoice.invoice_id } }), invoice);
  assert.deepEqual(await db.invoiceDetail.findUnique({ where: { detail_id: ticket.detail_id } }), ticket);
  assert.deepEqual(await db.departureSeat.findUnique({ where: { dep_seat_id: departureSeat.dep_seat_id } }), departureSeat);
  assert.equal((await readCustomerInvoice(db, others[0], invoice.invoice_id)).total_amount, "500000");
  await updateTrip(db, manager, trip.trip_id, { is_active: false });
  assert.equal(await db.auditLog.count({ where: { action: "TripAvailabilityChanged" } }), 1);
  await updateTrip(db, admin, trip.trip_id, { is_active: true });
  assert.equal((await listPublicTrips(db)).pagination.totalItems, 1);
  assert.equal((await readPublicTrip(db, trip.trip_id)).is_active, true);
});

test("database refuses new/reopened departures on archived trips while allowing existing trips to finish/cancel", async () => {
  const trip = await createTrip(db, manager, input);
  const closed = await db.departure.create({ data: { trip_id: trip.trip_id, departure_date: new Date("2030-01-01"),
    booking_deadline: new Date("2029-12-31"), min_passengers: 6, status: "Closed" } });
  const open = await db.departure.create({ data: { trip_id: trip.trip_id, departure_date: new Date("2030-01-02"),
    booking_deadline: new Date("2030-01-01"), min_passengers: 6, status: "Open" } });
  await updateTrip(db, manager, trip.trip_id, { is_active: false });
  await assert.rejects(database.sql.query(`INSERT INTO departures(trip_id,departure_date,booking_deadline,min_passengers)
    VALUES($1,'2030-01-01','2029-12-31',6)`, [trip.trip_id]), { code: "23514" });
  await assert.rejects(database.sql.query("UPDATE departures SET status='Open' WHERE departure_id=$1", [closed.departure_id]), { code: "23514" });
  await db.departure.update({ where: { departure_id: open.departure_id }, data: { status: "Open", min_passengers: 7 } });
  assert.equal((await db.departure.findUnique({ where: { departure_id: open.departure_id } })).min_passengers, 7);
  const otherTrip = await createTrip(db, manager, { ...input, name: "Inactive parent" });
  await updateTrip(db, manager, otherTrip.trip_id, { is_active: false });
  await assert.rejects(database.sql.query("UPDATE departures SET trip_id=$1 WHERE departure_id=$2", [otherTrip.trip_id, closed.departure_id]), { code: "23514" });
  await db.departure.update({ where: { departure_id: closed.departure_id }, data: { status: "Cancelled" } });
  assert.equal((await db.departure.findUnique({ where: { departure_id: closed.departure_id } })).status, "Cancelled");
  await updateTrip(db, manager, trip.trip_id, { is_active: true });
  const draft = await db.departure.create({ data: { trip_id: trip.trip_id, departure_date: new Date("2030-01-02"),
    booking_deadline: new Date("2030-01-01"), min_passengers: 6 } });
  await db.departure.update({ where: { departure_id: draft.departure_id }, data: { status: "Open" } });
});
