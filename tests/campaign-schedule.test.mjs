import assert from "node:assert/strict";
import { test } from "node:test";
import { createTestDatabase } from "./helpers/test-database.mjs";
import { applyTripPromotions, editPromotionCampaign, getTripPromotion } from "../src/server/services/promotions.ts";
import { tripCampaignPricing } from "../src/server/services/campaign-pricing.ts";
import { activeSalePrice } from "../src/server/services/fare-pricing.ts";

test("campaigns preserve separate periods, reject overlap atomically and choose the correct boundary price", async () => {
  const fixture = await createTestDatabase();
  const db = fixture.client;
  try {
    const user = await db.user.create({ data: { email: "admin@schedule.invalid", full_name: "Admin", phone: "0901234567", password_hash: "fixture", role: "Admin" } });
    const actor = { user_id: user.user_id, role: "Admin", auth_version: 0 };
    const trip = await db.trip.create({ data: { name: "Tuyến", city: "Đồng Nai", location_name: "Núi", length_km: "5",
      base_price: "500000", description: "Fixture", schedule_content: "Fixture",
      fare_policy: { sale: { percent: 99, starts_at: "2026-01-01T00:00:00Z", ends_at: "2036-01-01T00:00:00Z" }, tiers: [] } } });
    const create = (name, start, end, percent) => ({ kind: "sale", name, trip_ids: [trip.trip_id], fare_sale: {
      starts_at: start, ends_at: end, percent } });
    const a = create("Tháng 12", "2030-12-01T00:00:00Z", "2031-01-01T00:00:00Z", 10);
    const b = create("Tháng 1", a.fare_sale.ends_at, "2031-02-01T00:00:00Z", 20);
    await applyTripPromotions(db, actor, a);
    await applyTripPromotions(db, actor, b);
    const campaigns = await db.promotionCampaign.findMany({ orderBy: { campaign_id: "asc" } });
    assert.equal(campaigns.length, 2);
    assert.equal((await getTripPromotion(db, actor, trip.trip_id)).campaign_ids.sale, campaigns[0].campaign_id);
    assert.equal(await db.promotionCampaignTrip.count({ where: { trip_id: trip.trip_id } }), 2);
    const snapshot = JSON.stringify(await db.promotionCampaign.findMany());
    await assert.rejects(applyTripPromotions(db, actor, { ...a, name: "Trùng lịch" }), { code: "PROMOTION_OVERLAP" });
    await assert.rejects(editPromotionCampaign(db, actor, campaigns[1].campaign_id,
      { ...b, fare_sale: { ...b.fare_sale, starts_at: "2030-12-15T00:00:00Z" } }), { code: "PROMOTION_OVERLAP" });
    assert.equal(JSON.stringify(await db.promotionCampaign.findMany()), snapshot);
    for (const [time, expected, id] of [
      ["2030-11-30T23:59:59Z", "500000", undefined], [a.fare_sale.starts_at, "450000", campaigns[0].campaign_id],
      [b.fare_sale.starts_at, "400000", campaigns[1].campaign_id], [b.fare_sale.ends_at, "500000", undefined],
    ]) {
      const now = new Date(time);
      const current = (await tripCampaignPricing(db, [trip], now)).get(trip.trip_id);
      assert.equal(activeSalePrice("500000", current.policy, now), expected);
      assert.equal(current.campaignIds.sale, id);
    }
    const link = { trip_id: trip.trip_id, campaign_id: campaigns[0].campaign_id };
    await assert.rejects(db.promotionCampaignTrip.create({ data: link }), { code: "P2002" });
    const group = { kind: "group", trip_ids: [trip.trip_id], fare_tiers: [{ min_seats: 2, percent: 5 }] };
    await applyTripPromotions(db, actor, { ...group, name: "Đi nhóm tháng 12",
      fare_tier_window: { starts_at: a.fare_sale.starts_at, ends_at: a.fare_sale.ends_at } });
    await applyTripPromotions(db, actor, { ...group, name: "Đi nhóm tháng 1",
      fare_tier_window: { starts_at: b.fare_sale.starts_at, ends_at: b.fare_sale.ends_at } });
    await assert.rejects(applyTripPromotions(db, actor, { ...group, name: "Nhóm không giới hạn lịch" }), { code: "PROMOTION_OVERLAP" });
    assert.equal(await db.promotionCampaignTrip.count({ where: { trip_id: trip.trip_id } }), 4);
  } finally { await fixture.close(); }
});
