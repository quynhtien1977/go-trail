import assert from "node:assert/strict";
import { test } from "node:test";
import { farePolicySchema, farePolicyWriteSchema, voucherWriteSchema } from "../src/schemas/fare.ts";
import { activeSalePrice, calculateFare, fareQuote } from "../src/server/services/fare-pricing.ts";
import { departurePriceAt } from "../src/lib/catalog-client.ts";

const policy = { sale: { price: "550000", starts_at: "2026-11-30T17:00:00Z", ends_at: "2026-12-05T17:00:00Z" },
  tiers: [{ min_seats: 3, percent: 5 }, { min_seats: 5, percent: 10 }] };
const input = { original: "600000", policy, at: new Date("2026-12-01T00:00:00Z") };
const voucher = { code: "TRAIL100", kind: "fixed", minimum: "2000000", value: "100000" };

test("five seats stack sale, highest eligible group tier and voucher in that order", () => {
  const fare = calculateFare({ ...input, seats: 5, voucher });
  assert.deepEqual([fare.original_subtotal, fare.departure_discount, fare.group_discount, fare.voucher_discount,
    fare.total_amount, fare.savings_amount], ["3000000", "250000", "275000", "100000", "2375000", "625000"]);
  assert.equal(calculateFare({ ...input, seats: 2 }).group_discount, "0");
  assert.equal(calculateFare({ ...input, seats: 3 }).group_discount, "82500");
  assert.equal(fareQuote(1, { ...input, seats: 3 }, 4).next_tier, null);
  assert.equal(fareQuote(1, { ...input, seats: 3 }, 5).next_tier.total_amount, "2475000");
});

test("sale uses strict price and exclusive expiry, percent floors and limits use the after-group total", () => {
  assert.equal(activeSalePrice("600000", policy, new Date(policy.sale.ends_at)), "600000");
  assert.equal(activeSalePrice("500000", policy, input.at), "500000");
  assert.equal(calculateFare({ original: "101", policy: null, seats: 1, at: input.at,
    voucher: { ...voucher, kind: "percent", minimum: "0", value: "5" } }).voucher_discount, "5");
  assert.throws(() => calculateFare({ ...input, seats: 5, voucher: { ...voucher, minimum: "2475001" } }), { code: "VOUCHER_MINIMUM" });
  assert.throws(() => calculateFare({ ...input, seats: 5, voucher: { ...voucher, value: "2475000" } }), { code: "VOUCHER_AMOUNT" });
  assert.throws(() => fareQuote(1, { ...input, policy: null, seats: 2, original: "9999999999999" }, 10), { code: "FARE_UNPAYABLE" });
});

test("policy rejects duplicate tiers and voucher schema canonicalizes codes", () => {
  assert.equal(farePolicySchema.safeParse({ ...policy, tiers: [policy.tiers[0], policy.tiers[0]] }).success, false);
  assert.equal(voucherWriteSchema.parse({ ...voucher, code: " trail100 ", starts_at: null, ends_at: null,
    usage_limit: 1, trip_ids: [], paused: false }).code, "TRAIL100");
});

test("percentage route sale rounds down the discount per seat and runs before group and voucher", () => {
  const { starts_at, ends_at } = policy.sale;
  const sale = { percent: 10, starts_at, ends_at };
  const withPercent = farePolicyWriteSchema.parse({ sale, tiers: [{ min_seats: 2, percent: 5 }] });
  const fare = calculateFare({ ...input, original: "600009", policy: withPercent, seats: 2,
    voucher: { ...voucher, minimum: "0", value: "50000" } });
  assert.deepEqual([fare.sale_unit_price, fare.departure_discount, fare.group_discount, fare.total_amount],
    ["540009", "120000", "54000", "976018"]);
  assert.equal(activeSalePrice("650000", withPercent, input.at), "585000");
  assert.equal(activeSalePrice("9", withPercent, input.at), "9");
  assert.equal(activeSalePrice("600009", withPercent, new Date(ends_at)), "600009");
  for (const invalid of [{ ...sale, percent: 0 }, { ...sale, percent: 100 }, { ...sale, price: "550000" }]) {
    assert.equal(farePolicySchema.safeParse({ ...withPercent, sale: invalid }).success, false);
  }
});

test("new group pricing starts at two seats while legacy tiers keep their stored thresholds", () => {
  assert.equal(farePolicySchema.safeParse(policy).success, true);
  assert.equal(farePolicyWriteSchema.safeParse(policy).success, false);
  const updated = farePolicyWriteSchema.parse({ sale: policy.sale, tiers: [{ min_seats: 2, percent: 5 }, { min_seats: 5, percent: 10 }] });
  assert.equal(calculateFare({ ...input, policy: updated, seats: 1 }).group_discount, "0");
  const fare = calculateFare({ ...input, policy: updated, seats: 2, voucher: { ...voucher, minimum: "0", value: "50000" } });
  assert.deepEqual([fare.departure_discount, fare.group_discount, fare.voucher_discount, fare.total_amount, fare.savings_amount],
    ["100000", "55000", "50000", "995000", "205000"]);
});

test("a catalog page opened before or during a sale displays current prices at both boundaries", () => {
  const starts = Date.parse(policy.sale.starts_at);
  const ends = Date.parse(policy.sale.ends_at);
  const upcoming = { price: "600000", sale: policy.sale };
  const running = { price: "550000", original_price: "600000", sale: policy.sale };
  assert.deepEqual(departurePriceAt(upcoming, starts - 1), { price: "600000", original: undefined });
  assert.deepEqual(departurePriceAt(upcoming, starts), { price: "550000", original: "600000" });
  assert.deepEqual(departurePriceAt(running, ends - 1), { price: "550000", original: "600000" });
  assert.deepEqual(departurePriceAt(running, ends), { price: "600000", original: undefined });
});

test("scheduled seat discounts apply from the start until the exclusive end", () => {
  const tier_window = { starts_at: "2026-12-02T01:00:00Z", ends_at: "2026-12-03T01:00:00Z" };
  const scheduled = farePolicyWriteSchema.parse({ sale: policy.sale, tiers: [{ min_seats: 2, percent: 10 }], tier_window });
  const quote = (seats, at) => fareQuote(1, { ...input, policy: scheduled, seats, at: new Date(at) }, 10);
  const start = Date.parse(tier_window.starts_at), end = Date.parse(tier_window.ends_at);
  assert.equal(quote(2, start - 1).fare.group_discount, "0");
  assert.equal(quote(1, start - 1).next_tier, null);
  assert.equal(quote(2, start).fare.group_discount, "110000");
  assert.equal(quote(1, end - 1).next_tier.total_amount, "990000");
  assert.equal(quote(2, end).fare.group_discount, "0");
  assert.equal(quote(1, end).next_tier, null);
  assert.notEqual(quote(2, end - 1).quote_key, quote(2, end).quote_key);
  assert.equal(farePolicyWriteSchema.safeParse({
    ...scheduled, tier_window: { starts_at: tier_window.ends_at, ends_at: tier_window.starts_at },
  }).success, false);
});
