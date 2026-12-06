import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { createTestDatabase } from "./helpers/test-database.mjs";
import { applyTripPromotions, editPromotionCampaign, getTripPromotion, listPromotions, patchTripPromotion } from "../src/server/services/promotions.ts";

test("admin promotions merge sources, filter and paginate rows with stable keys", async () => {
  const fixture = await createTestDatabase();
  const db = fixture.client;
  try {
    const now = new Date("2026-12-02T12:00:00Z");
    const actors = {};
    for (const role of ["Admin", "RouteMgr"]) {
      const { user_id } = await db.user.create({ data: { role, full_name: role, email: role + "@promotions.test",
        phone: "0901234567", password_hash: "unused" } });
      actors[role] = { user_id, role, auth_version: 0 };
    }
    const trip = await db.trip.create({ data: { name: "Tà Năng", city: "Test", location_name: "Test", length_km: "10",
      base_price: "600000", description: "Test", schedule_content: "Test" } });
    const departure = { trip_id: trip.trip_id, departure_date: new Date("2026-12-10T12:00:00Z"),
      booking_deadline: new Date("2026-12-09T12:00:00Z"), min_passengers: 2 };
    await db.departure.create({ data: { ...departure, price_override: "650000" } });
    const sale = { price: "550000", starts_at: "2026-12-01T00:00:00Z", ends_at: "2026-12-05T00:00:00Z" };
    await db.departure.create({ data: { ...departure, fare_policy: { sale, tiers: [] } } });
    const list = (query) => listPromotions(db, actors.Admin, query, now);
    assert.equal((await list({})).pagination.totalItems, 0);
    const tiers = [{ min_seats: 2, percent: 5 }];
    await assert.rejects(getTripPromotion(db, actors.RouteMgr, trip.trip_id), { code: "FORBIDDEN" });
    await assert.rejects(patchTripPromotion(db, actors.RouteMgr, trip.trip_id, { fare_sale: sale }), { code: "FORBIDDEN" });
    await assert.rejects(patchTripPromotion(db, actors.Admin, trip.trip_id, { base_price: sale.price, fare_sale: sale }), { code: "INVALID_INPUT" });
    await patchTripPromotion(db, actors.Admin, trip.trip_id, { fare_sale: sale });
    await patchTripPromotion(db, actors.Admin, trip.trip_id, { fare_tiers: tiers });
    assert.deepEqual((await getTripPromotion(db, actors.Admin, trip.trip_id)).fare_policy, { sale, tiers });
    const terms = { kind: "fixed", value: "50000", minimum: "0", usage_limit: 2 };
    const universal = await db.voucher.create({ data: { ...terms, code: "GLOBAL" } });
    const scoped = await db.voucher.create({ data: { ...terms, code: "LOCAL", paused: true,
      trips: { create: { trip_id: trip.trip_id } } } });

    await assert.rejects(listPromotions(db, { ...actors.RouteMgr, role: "Admin" }), { code: "FORBIDDEN" });
    const all = await list({});
    assert.equal(all.pagination.totalItems, 4);
    assert.equal(all.items.find(row => row.id === universal.voucher_id && row.type === "voucher").scope, "Tất cả tuyến");
    const filtered = { q: "tà nĂng", status: "active", pageSize: 1 };
    const first = await list(filtered);
    const second = await list({ ...filtered, page: "2" });
    assert.deepEqual(first.pagination, { page: 1, pageSize: 1, totalPages: 2, totalItems: 2 });
    assert.deepEqual([first.items[0], second.items[0]].map(row => [row.type, row.id]), [["group", trip.trip_id], ["sale", trip.trip_id]]);
    assert.match(first.items[0].detail, /2 ghế giảm 5%/);
    assert.match(second.items[0].detail, /600\.000 đ → 550\.000 đ/);
    const pastEnd = await list({ ...filtered, page: 3 });
    assert.deepEqual(pastEnd.items, []);
    assert.equal(pastEnd.pagination.totalItems, 2);
    assert.deepEqual((await list({ q: "Tà Năng", type: "voucher" })).items.map(row => [row.id, row.status]), [[scoped.voucher_id, "paused"]]);
    assert.equal((await list({ q: "glOb" })).items[0].id, universal.voucher_id);
    await db.trip.update({ where: { trip_id: trip.trip_id }, data: { base_price: "400000" } });
    const inactive = await list({ status: "unavailable" });
    assert.deepEqual(inactive.items.map(row => [row.type, row.id]), [["sale", trip.trip_id]]);
    await patchTripPromotion(db, actors.Admin, trip.trip_id, { fare_sale: null });
    assert.deepEqual((await getTripPromotion(db, actors.Admin, trip.trip_id)).fare_policy, { sale: null, tiers });
    const window = { starts_at: "2026-12-03T01:00:00Z", ends_at: "2026-12-04T01:00:00Z" };
    await patchTripPromotion(db, actors.Admin, trip.trip_id, { fare_tier_window: window });
    const groupAt = async at => (await listPromotions(db, actors.Admin, { type: "group" }, new Date(at))).items[0];
    const before = await groupAt(now);
    assert.equal(before.status, "upcoming");
    assert.equal(before.starts_at, new Date(window.starts_at).toISOString());
    assert.equal(before.ends_at, new Date(window.ends_at).toISOString());
    assert.equal((await groupAt(window.starts_at)).status, "active");
    assert.equal((await groupAt(window.ends_at)).status, "expired");
    await patchTripPromotion(db, actors.Admin, trip.trip_id, { fare_tiers: [] });
    assert.equal((await getTripPromotion(db, actors.Admin, trip.trip_id)).fare_policy, undefined);
  } finally {
    await fixture.close();
  }
});

test("bulk promotions preserve route prices and other discounts and reject invalid batches atomically", async () => {
  const fixture = await createTestDatabase();
  const db = fixture.client;
  try {
    const actors = [];
    for (const role of ["Admin", "RouteMgr"]) {
      const { user_id } = await db.user.create({ data: { role, full_name: role, email: role + "@promo-batch.test",
        phone: "0901234567", password_hash: "unused" } });
      actors.push({ user_id, role, auth_version: 0 });
    }
    const [admin, manager] = actors;
    const originalTiers = [{ min_seats: 2, percent: 5 }];
    const sale = { price: "550000", starts_at: "2030-12-01T00:00:00Z", ends_at: "2030-12-05T00:00:00Z" };
    const trip = { name: "Tuyến", city: "Test", location_name: "Test", length_km: "10", base_price: "600000",
      description: "Test", schedule_content: "Test" };
    const first = await db.trip.create({ data: { ...trip, fare_policy: { sale: null, tiers: originalTiers } } });
    const second = await db.trip.create({ data: { ...trip, base_price: "500000" } });
    const outside = await db.trip.create({ data: { ...trip } });
    const ids = [second.trip_id, first.trip_id];
    const request = { kind: "sale", trip_ids: ids, fare_sale: sale };
    await assert.rejects(applyTripPromotions(db, manager, request), { code: "FORBIDDEN" });
    await assert.rejects(applyTripPromotions(db, admin, { ...request, trip_ids: [first.trip_id, first.trip_id] }), { code: "INVALID_INPUT" });
    await assert.rejects(applyTripPromotions(db, admin, request), { code: "INVALID_INPUT" });
    const read = id => getTripPromotion(db, admin, id);
    assert.deepEqual((await read(first.trip_id)).fare_policy, { sale: null, tiers: originalTiers });
    assert.equal(await db.auditLog.count({ where: { action: "TripPromotionChanged" } }), 0);
    const lowerSale = { ...sale, price: "450000" };
    assert.deepEqual(await applyTripPromotions(db, admin, { ...request, fare_sale: lowerSale, name: "Tuần lễ trekking" }), { applied: 2 });
    assert.deepEqual((await read(first.trip_id)).fare_policy, { sale: lowerSale, tiers: originalTiers });
    const programs = await listPromotions(db, admin, { type: "sale" }, new Date("2030-12-03T00:00:00Z"));
    assert.equal(programs.pagination.totalItems, 1);
    assert.equal(programs.items[0].title, "Tuần lễ trekking");
    assert.equal(programs.items[0].scope, "2 tuyến");
    const fare_tiers = [{ min_seats: 2, percent: 8 }, { min_seats: 5, percent: 12 }];
    await applyTripPromotions(db, admin, { kind: "group", trip_ids: ids, fare_tiers });
    const results = await Promise.all(ids.map(read));
    assert.deepEqual(results.map(row => row.base_price), ["500000", "600000"]);
    for (const row of results) assert.deepEqual(row.fare_policy, { sale: lowerSale, tiers: fare_tiers });
    assert.equal((await read(outside.trip_id)).fare_policy, undefined);
    const percentSale = { percent: 10, starts_at: sale.starts_at, ends_at: sale.ends_at };
    const fare_tier_window = { starts_at: null, ends_at: sale.ends_at };
    const groupCampaign = await db.promotionCampaign.findFirstOrThrow({ where: { kind: "group" } });
    const saleCampaign = await db.promotionCampaign.findFirstOrThrow({ where: { kind: "sale" } });
    await editPromotionCampaign(db, admin, groupCampaign.campaign_id, { kind: "group", trip_ids: ids, fare_tiers, fare_tier_window });
    await editPromotionCampaign(db, admin, saleCampaign.campaign_id, { ...request, fare_sale: percentSale });
    assert.deepEqual((await read(first.trip_id)).fare_policy, { sale: percentSale, tiers: fare_tiers, tier_window: fare_tier_window });
    const percentageOffers = await listPromotions(db, admin, { type: "sale", status: "active" }, new Date("2030-12-03T00:00:00Z"));
    assert.deepEqual(percentageOffers.items.map(row => row.detail), ["Giảm 10%"]);
    await db.trip.update({ where: { trip_id: second.trip_id }, data: { is_active: false } });
    await assert.rejects(applyTripPromotions(db, admin, { kind: "group", trip_ids: ids, fare_tiers: originalTiers }), { code: "RESOURCE_CONFLICT" });
    assert.deepEqual((await read(first.trip_id)).fare_policy.tiers, fare_tiers);
  } finally { await fixture.close(); }
});

test("route migration lifts unanimous policies and retains ambiguous departure records", async () => {
  const migration = "20261202000000_trekking_route_promotions";
  const { sql, client, close } = await createTestDatabase({ beforeMigration: migration });
  try {
    const routes = [];
    for (const name of ["Unanimous", "Different", "Partial"]) {
      routes.push(await client.trip.create({ data: { name, city: "Test", location_name: name, length_km: "5",
        base_price: "600000", description: "Test", schedule_content: "Test" }, select: { trip_id: true } }));
    }
    const policy = { sale: null, tiers: [{ min_seats: 2, percent: 5 }] };
    const different = { sale: null, tiers: [{ min_seats: 2, percent: 10 }] };
    for (const [index, { trip_id }] of routes.entries()) {
      await client.departure.create({ data: { trip_id, min_passengers: 1, departure_date: new Date("2030-01-02"),
        booking_deadline: new Date("2030-01-01"), fare_policy: policy } });
      await client.departure.create({ data: { trip_id, min_passengers: 1, departure_date: new Date("2030-01-03"),
        booking_deadline: new Date("2030-01-01"), fare_policy: [policy, different, undefined][index] } });
    }
    await sql.exec(await readFile(new URL(`../prisma/migrations/${migration}/migration.sql`, import.meta.url), "utf8"));
    const { rows } = await sql.query("SELECT fare_policy FROM trips ORDER BY trip_id");
    assert.deepEqual(rows.map(row => row.fare_policy), [policy, null, null]);
    const legacy = await sql.query("SELECT fare_policy FROM departures ORDER BY departure_id");
    assert.deepEqual(legacy.rows.map(row => row.fare_policy), [policy, policy, policy, different, policy, null]);
  } finally { await close(); }
});

test("promotions list, applied-trip prices, and route overview return voucher limits, pricing, campaigns, and applicable vouchers", async () => {
  const fixture = await createTestDatabase();
  const db = fixture.client;
  try {
    const adminRow = await db.user.create({
      data: { email: "promo-overview-admin@example.test", password_hash: "x", full_name: "Admin", phone: "0900000001", role: "Admin" },
    });
    const adminActor = { user_id: adminRow.user_id, role: "Admin", auth_version: 0 };
    const tripFields = { city: "Tây Ninh", location_name: "Đỉnh Bà Đen", length_km: "10", base_price: "500000", description: "D", schedule_content: "S" };
    const tripA = await db.trip.create({ data: { ...tripFields, name: "Tuyến A", base_price: "500000" } });
    const tripB = await db.trip.create({ data: { ...tripFields, name: "Tuyến B", base_price: "600000" } });

    const now = new Date();
    const startsAt = new Date(now.getTime() - 24 * 3600_000).toISOString();
    const endsAt = new Date(now.getTime() + 14 * 24 * 3600_000).toISOString();

    await applyTripPromotions(db, adminActor, {
      kind: "sale",
      name: "Ưu đãi cuối tuần",
      trip_ids: [tripA.trip_id],
      fare_sale: { price: "420000", starts_at: startsAt, ends_at: endsAt },
    });
    await applyTripPromotions(db, adminActor, {
      kind: "group",
      name: "Nhóm bạn đồng hành",
      trip_ids: [tripA.trip_id],
      fare_tiers: [{ min_seats: 2, percent: 10 }, { min_seats: 4, percent: 15 }],
      fare_tier_window: { starts_at: startsAt, ends_at: endsAt },
    });

    const { getPromotionDetail } = await import("../src/server/services/promotions.ts");
    const { createManagedVoucher } = await import("../src/server/services/vouchers.ts");

    const globalVoucher = await createManagedVoucher(db, adminActor, {
      code: "TOANTUYEN26",
      kind: "fixed",
      value: "30000",
      minimum: "0",
      usage_limit: 2,
      starts_at: startsAt,
      ends_at: endsAt,
      paused: false,
      trip_ids: [],
    });
    const otherTripVoucher = await createManagedVoucher(db, adminActor, {
      code: "RIENGB26",
      kind: "percent",
      value: "15",
      minimum: "0",
      usage_limit: 5,
      starts_at: startsAt,
      ends_at: endsAt,
      paused: false,
      trip_ids: [tripB.trip_id],
    });

    const voucherPage = await listPromotions(db, adminActor, { type: "voucher" }, now);
    const toanTuyenRow = voucherPage.items.find(item => item.title === "TOANTUYEN26");
    assert.ok(toanTuyenRow, `Missing TOANTUYEN26 in ${JSON.stringify(voucherPage.items)}`);
    assert.ok(toanTuyenRow.detail.includes("Đã dùng 0/2"), `Expected Đã dùng 0/2 in ${toanTuyenRow.detail}`);

    const saleCampaign = await db.promotionCampaign.findFirstOrThrow({ where: { kind: "sale" } });
    const groupCampaign = await db.promotionCampaign.findFirstOrThrow({ where: { kind: "group" } });

    const saleTripsDetail = await getPromotionDetail(db, adminActor, { source: "campaign", type: "sale", id: saleCampaign.campaign_id, tab: "trips" }, now);
    assert.equal(saleTripsDetail.tab, "trips");
    assert.equal(saleTripsDetail.items.items[0].base_price, "500000");
    assert.equal(saleTripsDetail.items.items[0].sale_price, "420000");

    const groupTripsDetail = await getPromotionDetail(db, adminActor, { source: "campaign", type: "group", id: groupCampaign.campaign_id, tab: "trips" }, now);
    assert.equal(groupTripsDetail.tab, "trips");
    assert.equal(groupTripsDetail.items.items[0].base_price, "500000");
    assert.deepEqual(groupTripsDetail.items.items[0].group_tiers, [{ min_seats: 2, percent: 10 }, { min_seats: 4, percent: 15 }]);

    const voucherTripsDetail = await getPromotionDetail(db, adminActor, { source: "voucher", type: "voucher", id: otherTripVoucher.voucher_id, tab: "trips" }, now);
    assert.equal(voucherTripsDetail.tab, "trips");
    assert.equal(voucherTripsDetail.items.items[0].base_price, "600000");

    const overviewA = await getTripPromotion(db, adminActor, tripA.trip_id);
    assert.equal(overviewA.campaigns?.sale?.name, "Ưu đãi cuối tuần");
    assert.equal(overviewA.campaigns?.group?.name, "Nhóm bạn đồng hành");
    assert.deepEqual(overviewA.vouchers?.map(v => v.voucher_id), [globalVoucher.voucher_id]);
    assert.deepEqual(overviewA.vouchers?.map(v => v.code), ["TOANTUYEN26"]);
    assert.equal(overviewA.vouchers?.[0]?.usage_limit, 2);
  } finally {
    await fixture.close();
  }
});
