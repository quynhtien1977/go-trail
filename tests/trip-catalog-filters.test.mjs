import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyRanges, filterCatalogTrips, rangeError, tagKey } from "../src/lib/trip-catalog-filters.ts";

const trips = [
  { name: "Núi Bà Đen", city: "Tây Ninh", location_name: "Bà Đen", difficulty_level: "2", tags: ["Săn mây"],
    length_km: "9.50", peak_height_m: 986, base_price: "600000" },
  { name: "Tuyến Bà Đen tham quan", city: "Tây Ninh", location_name: "Bà Đen", difficulty_level: null, tags: [],
    length_km: "10", peak_height_m: null, base_price: "90000" },
];
const filters = { q: "", city: "", difficulty: "", tag: "", ranges: emptyRanges };

test("accent-insensitive search combines with region, difficulty, tags and inclusive numerical ranges", () => {
  assert.deepEqual(filterCatalogTrips(trips, { ...filters, q: "Ba Den", city: "Tây Ninh" }), trips);
  assert.deepEqual(filterCatalogTrips(trips, { ...filters, q: "Ba Den", city: "Tây Ninh", difficulty: "2", tag: tagKey("SĂN MÂY"),
    ranges: { length_km: { min: "9.5", max: "10" }, peak_height_m: { min: "986", max: "" }, base_price: { min: "100000", max: "600000" } },
  }), [trips[0]]);
  assert.deepEqual(filterCatalogTrips(trips, { ...filters, difficulty: "5", tag: tagKey("Săn mây") }), []);
  assert.deepEqual(filterCatalogTrips(trips, { ...filters, ranges: { ...emptyRanges, peak_height_m: { min: "0", max: "" } } }), [trips[0]]);
});

test("ranges reject reversed bounds, negative values and excess decimals", () => {
  assert.equal(rangeError("length_km", { min: "0.01", max: "" }), undefined);
  assert.ok(rangeError("length_km", { min: "10", max: "9.5" }));
  assert.ok(rangeError("length_km", { min: "0.001", max: "" }));
  assert.ok(rangeError("base_price", { min: "-1", max: "" }));
  assert.ok(rangeError("peak_height_m", { min: "x", max: "" }));
});

test("the price range matches the advertised sale price or the regular price without a sale", () => {
  const sale = { ...trips[0], sale_price: "450000" };
  const candidates = [sale, trips[1]];
  const range = (min, max) => ({ ...filters, ranges: { ...emptyRanges, base_price: { min, max } } });
  assert.deepEqual(filterCatalogTrips(candidates, range("450000", "450000")), [sale]);
  assert.deepEqual(filterCatalogTrips(candidates, range("600000", "")), []);
  assert.deepEqual(filterCatalogTrips(candidates, range("", "90000")), [trips[1]]);
});
