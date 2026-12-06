import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createTestDatabase } from "./helpers/test-database.mjs";
import * as inventory from "../src/server/services/inventory.ts";
import * as suppliers from "../src/server/services/suppliers.ts";
import * as receipts from "../src/server/services/stock-receipts.ts";

let database, db, hr, otherHr, admin, routeMgr;

before(async () => {
  database = await createTestDatabase();
  db = database.client;
  async function actor(role, label) {
    const row = await db.user.create({ data: { role, email: `${label}@warehouse.example.test`,
      full_name: label, phone: "0900000000", password_hash: "fixture" } });
    return { user_id: row.user_id, role, auth_version: row.auth_version };
  }
  hr = await actor("HRMgr", "warehouse-owner");
  otherHr = await actor("HRMgr", "warehouse-peer");
  admin = await actor("Admin", "warehouse-admin");
  routeMgr = await actor("RouteMgr", "warehouse-route");
});
after(async () => { await database?.close(); });

const itemData = name => ({ name, category: "Gear", unit: "bộ", unit_price: "15000" });
const receiptData = (itemId, key, supplierId) => ({ idempotency_key: key, supplier_id: supplierId,
  adjustment: "0", invoice_total: "15000", lines: [{ item_id: itemId, unit_cost: "15000", quantity: 1 }] });

test("unused material is hidden, protected against edits, and can be imported again", async () => {
  const data = itemData("Đèn đeo đầu");
  const item = await inventory.createSupplyItem(db, hr, data);
  await assert.rejects(inventory.removeSupplyItem(db, routeMgr, item.item_id), { code: "FORBIDDEN" });
  const deleted = await inventory.removeSupplyItem(db, hr, item.item_id);
  assert.deepEqual(await inventory.removeSupplyItem(db, admin, item.item_id), deleted);
  const retained = await db.supplyItem.findUniqueOrThrow({ where: { item_id: item.item_id } });
  assert.ok(retained.deleted_at);
  assert.equal(retained.is_active, false);
  await assert.rejects(inventory.readSupplyItem(db, hr, item.item_id), { code: "NOT_FOUND" });
  await assert.rejects(inventory.updateSupplyItem(db, hr, item.item_id, { is_active: true }), { code: "NOT_FOUND" });
  assert.deepEqual(await inventory.exportSupplyItems(db, hr, { ids: [item.item_id] }), []);
  assert.equal((await inventory.listSupplyItems(db, hr, { category: "Gear" })).items.some(row => row.item_id === item.item_id), false);
  await assert.rejects(inventory.createSupplyItem(db, hr, { ...data, unit: "cái" }), { code: "SUPPLY_UNIT_IMMUTABLE", status: 409 });
  await assert.rejects(inventory.importSupplyItems(db, hr, { rows: [itemData("Không được nhập dở"), { ...data, unit: "cái" }] }),
    { code: "SUPPLY_UNIT_IMMUTABLE", status: 409 });
  assert.equal(await db.supplyItem.count({ where: { name: "Không được nhập dở" } }), 0);
  assert.ok((await db.supplyItem.findUniqueOrThrow({ where: { item_id: item.item_id } })).deleted_at);
  assert.deepEqual(await inventory.importSupplyItems(db, hr, { rows: [data] }), { created: 0, restored: 1, skipped: [] });
  assert.equal((await inventory.readSupplyItem(db, hr, item.item_id)).on_hand, 0);
  assert.deepEqual(await inventory.importSupplyItems(db, hr, { rows: [data] }), { created: 0, skipped: [data.name] });
  assert.equal(await db.auditLog.count({ where: { action: "SupplyItemDeleted", record_id: String(item.item_id) } }), 1);
});

test("only the author may delete a draft before submission and its visible references are released", async () => {
  const item = await inventory.createSupplyItem(db, hr, itemData("Túi chống nước"));
  const supplier = await suppliers.createSupplier(db, hr, { name: "Cửa hàng Sao Mai" });
  const payload = { ...receiptData(item.item_id, "warehouse-delete-draft-001", supplier.supplier_id), invoice_number: "PN-001" };
  const draft = await receipts.createReceiptDraft(db, hr, payload);
  await assert.rejects(inventory.removeSupplyItem(db, hr, item.item_id), { code: "RESOURCE_CONFLICT" });
  await assert.rejects(suppliers.removeSupplier(db, admin, supplier.supplier_id), { code: "RESOURCE_CONFLICT" });
  await assert.rejects(receipts.removeStockReceiptDraft(db, otherHr, draft.receipt_id), { code: "NOT_FOUND" });
  await assert.rejects(receipts.removeStockReceiptDraft(db, admin, draft.receipt_id), { code: "FORBIDDEN" });
  const before = await receipts.listStockReceipts(db, hr, { supplier_id: String(supplier.supplier_id) });
  assert.equal(before.summary.Draft, 1);
  assert.equal((await receipts.listStockReceipts(db, otherHr, { supplier_id: String(supplier.supplier_id) })).summary.Draft, 0);

  const deleted = await receipts.removeStockReceiptDraft(db, hr, draft.receipt_id);
  assert.deepEqual(await receipts.removeStockReceiptDraft(db, hr, draft.receipt_id), deleted);
  await assert.rejects(receipts.readStockReceipt(db, hr, draft.receipt_id), { code: "NOT_FOUND" });
  await assert.rejects(receipts.changeStockReceipt(db, hr, draft.receipt_id, { action: "submit", version: 0 }), { code: "NOT_FOUND" });
  await assert.rejects(receipts.createReceiptDraft(db, hr, payload), { code: "RESOURCE_CONFLICT" });
  assert.equal((await receipts.listStockReceipts(db, hr, { supplier_id: String(supplier.supplier_id) })).summary.Draft, 0);
  assert.equal(await db.stockReceiptLine.count({ where: { receipt_id: draft.receipt_id } }), 1);
  const replacement = await receipts.createReceiptDraft(db, hr, { ...payload, idempotency_key: "warehouse-delete-draft-002" });
  assert.notEqual(replacement.receipt_id, draft.receipt_id);
  await receipts.removeStockReceiptDraft(db, hr, replacement.receipt_id);
  await inventory.removeSupplyItem(db, hr, item.item_id);
  await suppliers.removeSupplier(db, admin, supplier.supplier_id);
  assert.equal((await suppliers.listSuppliers(db, hr)).some(row => row.supplier_id === supplier.supplier_id), false);
});

test("posted history stays readable, and stock counters count the category beyond the current page", async () => {
  const item = await inventory.createSupplyItem(db, hr, { ...itemData("Băng gạc"), category: "Medical", low_stock_threshold: 1 });
  const existing = await inventory.createSupplyItem(db, hr, { ...itemData("Khăn tam giác"), category: "Medical" });
  const supplier = await suppliers.createSupplier(db, admin, { name: "Kho An Bình" });
  const draft = await receipts.createReceiptDraft(db, hr, receiptData(item.item_id, "warehouse-posted-receipt-001", supplier.supplier_id));
  const pending = await receipts.changeStockReceipt(db, hr, draft.receipt_id, { action: "submit", version: draft.version });
  await assert.rejects(receipts.removeStockReceiptDraft(db, hr, draft.receipt_id), { code: "RESOURCE_CONFLICT" });
  const posted = await receipts.changeStockReceipt(db, admin, draft.receipt_id, { action: "approve", version: pending.version });
  await suppliers.removeSupplier(db, hr, supplier.supplier_id);
  assert.deepEqual(await receipts.readStockReceipt(db, admin, draft.receipt_id), posted);
  assert.equal((await suppliers.listSuppliers(db, hr)).some(row => row.supplier_id === supplier.supplier_id), false);
  const restored = await suppliers.createSupplier(db, hr, { name: supplier.name });
  assert.equal(restored.supplier_id, supplier.supplier_id);
  assert.equal(await db.supplyTransaction.count({ where: { item_id: item.item_id } }), 1);
  await assert.rejects(inventory.removeSupplyItem(db, admin, item.item_id), { code: "RESOURCE_CONFLICT" });
  await inventory.updateSupplyItem(db, hr, existing.item_id, { is_active: false });
  const list = await inventory.listSupplyItems(db, hr, { category: "Medical", pageSize: 1, is_active: "true", include_summary: "true" });
  assert.equal(list.items.length, 1);
  assert.deepEqual(list.summary, { active: 1, low_stock: 1, inactive: 1 });
});
