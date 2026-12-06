import assert from "node:assert/strict";
import { test } from "node:test";
import { createSupplyItemSchema, updateSupplyItemSchema } from "../src/schemas/inventory.ts";
import { checkSupplyRows, supplyTemplate, supplyColumns, toTable, toCsv, parseCsv } from "../src/lib/data-transfer.ts";
import { storageImageUrl } from "../src/schemas/storage-image.ts";

const item = { name: "Nước uống", category: "Drink", unit: "chai" };
const external = "https://images.unsplash.com/photo-150?auto=format&fit=crop&w=800";

test("supply form and Excel share public HTTPS image validation, including CDN query strings", () => {
  assert.equal(createSupplyItemSchema.parse({ ...item, image_url: ` ${external} ` }).image_url, external);
  assert.equal(updateSupplyItemSchema.parse({ image_url: external }).image_url, external);
  const table = toTable(supplyColumns, [{ ...item, image_url: external, item_id: 1, unit_price: null,
    low_stock_threshold: null, on_hand: 0, is_active: true, created_at: "2026-12-06T00:00:00Z" }]);
  const imported = checkSupplyRows(parseCsv(toCsv(table)));
  assert.deepEqual(imported.problems, []);
  assert.equal(imported.rows[0].image_url, external);
  assert.equal(storageImageUrl("fleet").safeParse(external).success, false, "fleet rules are unchanged");
});

test("invalid or insecure supply image URLs identify the image field", () => {
  for (const image of ["not a URL", "http://example.com/a.jpg", "javascript:alert(1)", "data:image/png;base64,AAAA", "https://user:password@example.com/a.jpg"]) {
    const parsed = createSupplyItemSchema.safeParse({ ...item, image_url: image });
    assert.equal(parsed.success, false, image);
    assert.ok(parsed.error.issues.some(issue => issue.path[0] === "image_url"));
    assert.ok(checkSupplyRows([supplyTemplate.headers, ["Nước uống", "Drink", "chai", null, null, image]]).problems.length);
  }
});
