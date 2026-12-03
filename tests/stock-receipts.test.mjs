import assert from "node:assert/strict";
import { test } from "node:test";
import { createTestDatabase } from "./helpers/test-database.mjs";
import { getItemStock } from "../src/server/repositories/inventory.ts";
import { financeTotals } from "../src/server/repositories/revenue.ts";
import { changeStockReceipt, createReceiptDraft, editReceiptDraft, listStockReceipts, readStockReceipt } from "../src/server/services/stock-receipts.ts";

test("warehouse draft needs no supplier invoice and admin approval records a simulated payment and stock once", async t => {
  const database = await createTestDatabase();
  t.after(() => database.close());
  const db = database.client;
  const hr = await db.user.create({ data: { email: "hr-simple@receipt.test", full_name: "Kho", phone: "02400000533", role: "HRMgr", password_hash: "isolated" } });
  const admin = await db.user.create({ data: { email: "admin-simple@receipt.test", full_name: "Admin", phone: "02400000534", role: "Admin", password_hash: "isolated" } });
  const warehouse = { user_id: hr.user_id, role: "HRMgr", auth_version: 0 };
  const reviewer = { user_id: admin.user_id, role: "Admin", auth_version: 0 };
  const water = await db.supplyItem.create({ data: { name: "Nước theo chai", unit: "chai", category: "Drink", unit_price: "6000" } });
  const fields = { adjustment: "0", invoice_total: "14000", lines: [{ item_id: water.item_id, quantity: 2, unit_cost: "7000" }] };
  const draft = await createReceiptDraft(db, warehouse, { idempotency_key: "simple-receipt-key-001", ...fields });
  assert.equal(draft.supplier_name, null);
  assert.equal(draft.invoice_number, null);
  assert.equal(await getItemStock(db, water.item_id), 0);
  assert.equal((await db.supplyItem.findUniqueOrThrow({ where: { item_id: water.item_id } })).unit_price.toFixed(0), "6000");
  const pending = await changeStockReceipt(db, warehouse, draft.receipt_id, { action: "submit", version: draft.version });
  assert.equal((await db.supplyItem.findUniqueOrThrow({ where: { item_id: water.item_id } })).unit_price.toFixed(0), "6000");
  const returned = await changeStockReceipt(db, reviewer, draft.receipt_id, { action: "return", version: pending.version, reason: "Kiểm tra lại" });
  assert.equal((await db.supplyItem.findUniqueOrThrow({ where: { item_id: water.item_id } })).unit_price.toFixed(0), "6000");
  const edited = await editReceiptDraft(db, warehouse, draft.receipt_id, { ...fields, version: returned.version });
  const ready = await changeStockReceipt(db, warehouse, draft.receipt_id, { action: "submit", version: edited.version });
  const posted = await changeStockReceipt(db, reviewer, draft.receipt_id, { action: "approve", version: ready.version });
  assert.equal(posted.status, "Posted");
  assert.ok(posted.posted_at);
  assert.equal(posted.simulated_paid_at, posted.posted_at);
  assert.equal(await getItemStock(db, water.item_id), 2);
  assert.equal((await db.supplyItem.findUniqueOrThrow({ where: { item_id: water.item_id } })).unit_price.toFixed(0), "7000");
  assert.equal((await db.supplyTransaction.findFirstOrThrow()).unit_cost.toFixed(0), "7000");
  assert.equal(await db.auditLog.count({ where: { action: "MoneyRecorded", table_name: "stock_receipts" } }), 1);
  assert.deepEqual(await changeStockReceipt(db, reviewer, draft.receipt_id, { action: "approve", version: ready.version }), posted);
  assert.equal(await getItemStock(db, water.item_id), 2);
});

test("stock receipt approval reconciles invoices, enforces role and ownership, and posts stock and expenses once", async t => {
  const database = await createTestDatabase();
  t.after(() => database.close());
  const db = database.client;
  async function actor(name, role) {
    const row = await db.user.create({ data: { email: `${name}@receipt.test`, full_name: name, phone: "02400000532",
      role, password_hash: "isolated" } });
    return { user_id: row.user_id, role, auth_version: row.auth_version };
  }
  const warehouse = await actor("warehouse", "HRMgr");
  const other = await actor("other-warehouse", "HRMgr");
  const admin = await actor("reviewer", "Admin");
  const manager = await actor("route-manager", "RouteMgr");
  const leader = await actor("leader", "Leader");
  const customer = await actor("customer", "Customer");
  const water = await db.supplyItem.create({ data: { name: "Nước", unit: "chai", category: "Drink", unit_price: "10000" } });
  const kit = await db.supplyItem.create({ data: { name: "Bộ cứu thương", unit: "bộ", category: "Medical", unit_price: "25000" } });
  const clock = new Date("2026-11-30T02:00:00Z");
  await db.supplyTransaction.create({ data: { item_id: water.item_id, txn_type: "Receive", quantity: 1,
    unit_cost: "10000", note: "Giá tham khảo mô phỏng dev", created_by_user_id: warehouse.user_id,
    idempotency_key: "legacy-receipt-fixture", created_at: clock } });
  const { page: oldReceipts } = await listStockReceipts(db, warehouse, { source: "legacy" });
  assert.equal(oldReceipts.items.length, 1);
  assert.equal(oldReceipts.items[0].note, "Giá tham khảo mô phỏng dev");
  assert.equal((await listStockReceipts(db, other, { source: "legacy" })).page.items.length, 0);

  const fields = { supplier_name: "Nhà cung cấp A", supplier_tax_id: "VN-12345", invoice_number: "A/0081",
    invoice_date: "2026-11-29", invoice_total: "75000", adjustment: "-5000", note: "Chiết khấu cuối hóa đơn",
    lines: [{ item_id: water.item_id, quantity: 3, unit_cost: "10000" },
      { item_id: kit.item_id, quantity: 2, unit_cost: "25000" }] };
  const payload = { ...fields, idempotency_key: "warehouse-receipt-test" };
  for (const denied of [admin, manager, leader, customer]) {
    await assert.rejects(createReceiptDraft(db, denied, payload), { code: "FORBIDDEN" });
  }
  await assert.rejects(createReceiptDraft(db, warehouse, { ...payload, invoice_total: "80000" }), { code: "INVALID_INPUT" });
  const draft = await createReceiptDraft(db, warehouse, payload);
  assert.equal(draft.status, "Draft");
  assert.deepEqual(await createReceiptDraft(db, warehouse, { ...payload, lines: [...payload.lines].reverse() }), draft);
  await assert.rejects(createReceiptDraft(db, warehouse, {
    ...payload, invoice_number: "a/ 0081", supplier_tax_id: "vn-12345", idempotency_key: "warehouse-other-key-test",
  }), { code: "RESOURCE_CONFLICT" });
  for (const denied of [manager, leader, customer]) {
    await assert.rejects(readStockReceipt(db, denied, draft.receipt_id), { code: "FORBIDDEN" });
    await assert.rejects(listStockReceipts(db, denied, {}), { code: "FORBIDDEN" });
  }
  await assert.rejects(readStockReceipt(db, other, draft.receipt_id), { code: "NOT_FOUND" });
  assert.equal((await listStockReceipts(db, other, {})).page.items.length, 0);
  await assert.rejects(editReceiptDraft(db, other, draft.receipt_id, { ...fields, version: draft.version }), { code: "NOT_FOUND" });
  await assert.rejects(editReceiptDraft(db, admin, draft.receipt_id, { ...fields, version: draft.version }), { code: "FORBIDDEN" });
  const move = (who, action, version, extra = {}) => changeStockReceipt(db, who, draft.receipt_id, { action, version, ...extra }, clock);
  await assert.rejects(move(admin, "approve", draft.version), { code: "RESOURCE_CONFLICT" });
  const pending = await move(warehouse, "submit", draft.version);
  await assert.rejects(move(warehouse, "approve", pending.version), { code: "FORBIDDEN" });
  assert.equal(await getItemStock(db, water.item_id), 1);
  assert.equal((await financeTotals(db, 2026)).annual[0].supplies_cost, "10000");
  const returned = await move(admin, "return", pending.version, { reason: "Bổ sung ghi chú" });
  assert.equal(returned.review_note, "Bổ sung ghi chú");
  const edited = await editReceiptDraft(db, warehouse, draft.receipt_id, { ...fields, version: returned.version, note: "Đã bổ sung" });
  const ready = await move(warehouse, "submit", edited.version);
  assert.equal(ready.review_note, null);
  await assert.rejects(move(admin, "approve", pending.version), { code: "RESOURCE_CONFLICT" });
  await db.supplyItem.update({ where: { item_id: kit.item_id }, data: { is_active: false } });
  await assert.rejects(move(admin, "approve", ready.version), { code: "RESOURCE_CONFLICT" });
  assert.equal(await db.supplyTransaction.count(), 1);
  await db.supplyItem.update({ where: { item_id: kit.item_id }, data: { is_active: true } });
  const posted = await move(admin, "approve", ready.version);
  assert.equal(posted.status, "Posted");
  assert.equal(posted.invoice_total, "75000");
  assert.equal(posted.reviewer_name, "reviewer");
  assert.deepEqual(await move(admin, "approve", ready.version), posted);
  assert.equal(await getItemStock(db, water.item_id), 4);
  assert.equal(await getItemStock(db, kit.item_id), 2);
  assert.equal(await db.supplyTransaction.count({ where: { receipt_line_id: { not: null } } }), 2);
  assert.equal(await db.auditLog.count({ where: { action: "MoneyRecorded", table_name: "stock_receipts" } }), 1);
  assert.equal((await financeTotals(db, 2026)).annual[0].supplies_cost, "85000");
  assert.equal((await listStockReceipts(db, admin, { source: "legacy" })).page.items.length, 1);
  await assert.rejects(editReceiptDraft(db, warehouse, draft.receipt_id, { ...fields, version: posted.version }), { code: "RESOURCE_CONFLICT" });
});
