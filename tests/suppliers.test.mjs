import assert from "node:assert/strict";
import { test } from "node:test";
import { createTestDatabase } from "./helpers/test-database.mjs";
import { createSupplier, listSuppliers } from "../src/server/services/suppliers.ts";
import { createReceiptDraft, listStockReceipts } from "../src/server/services/stock-receipts.ts";

test("warehouse and admin manage supplier references and can filter their purchase documents", async t => {
  const database = await createTestDatabase();
  t.after(() => database.close());
  const db = database.client;
  const actor = async (email, role) => {
    const row = await db.user.create({ data: { email, full_name: role, phone: "02400000001", role, password_hash: "isolated" } });
    return { user_id: row.user_id, role, auth_version: 0 };
  };
  const hr = await actor("hr@supplier.test", "HRMgr");
  const admin = await actor("admin@supplier.test", "Admin");
  const route = await actor("route@supplier.test", "RouteMgr");
  const supplier = await createSupplier(db, hr, { name: "Cửa hàng A", website_url: "https://shop.example" });
  const other = await createSupplier(db, admin, { name: "Cửa hàng B" });
  assert.equal((await listSuppliers(db, hr)).length, 2);
  await assert.rejects(createSupplier(db, route, { name: "Không có quyền" }), { code: "FORBIDDEN" });
  await assert.rejects(listSuppliers(db, route), { code: "FORBIDDEN" });
  await assert.rejects(createSupplier(db, hr, { name: "Cửa hàng A" }), { code: "RESOURCE_CONFLICT" });

  const item = await db.supplyItem.create({ data: { name: "Bánh", category: "Food", unit: "gói", unit_price: "10000" } });
  const fields = { supplier_id: supplier.supplier_id, idempotency_key: "supplier-receipt-key-01",
    adjustment: "0", invoice_total: "20000", lines: [{ item_id: item.item_id, quantity: 2, unit_cost: "10000" }] };
  const receipt = await createReceiptDraft(db, hr, fields);
  assert.equal(receipt.supplier_id, supplier.supplier_id);
  assert.equal(receipt.supplier_name, "Cửa hàng A");
  assert.deepEqual(await createReceiptDraft(db, hr, fields), receipt);
  assert.equal((await listStockReceipts(db, admin, { supplier_id: String(supplier.supplier_id) })).page.items.length, 1);
  assert.equal((await listStockReceipts(db, admin, { supplier_id: String(other.supplier_id) })).page.items.length, 0);
  assert.equal(await db.auditLog.count({ where: { action: "SupplierCreated", table_name: "suppliers" } }), 2);
});
