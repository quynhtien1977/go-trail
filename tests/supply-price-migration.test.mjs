import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { createTestDatabase } from "./helpers/test-database.mjs";

test("supply price migration keeps old stock and invoice records without claiming an old payment", async t => {
  const migration = "20261201010000_supply_item_unit_price";
  const database = await createTestDatabase({ beforeMigration: migration });
  t.after(() => database.close());
  await database.sql.exec(`
    INSERT INTO users(email, password_hash, full_name, phone, role) VALUES
      ('warehouse@migration.test', 'hash', 'Warehouse', '0900000001', 'HRMgr'),
      ('admin@migration.test', 'hash', 'Admin', '0900000002', 'Admin');
    INSERT INTO supply_items(name, category, unit) VALUES ('Vật tư cũ', 'Drink', 'chai');
    INSERT INTO stock_receipts(status, idempotency_key, supplier_name, supplier_key, invoice_number, invoice_key,
      invoice_date, adjustment, invoice_total, author_id, reviewer_id, posted_at)
      VALUES ('Posted', 'legacy-migration-key', 'Nhà cung cấp cũ', 'name:old', 'HĐ-1', 'hd-1',
      '2026-01-01', 0, 5000, 1, 2, '2026-01-01T00:00:00Z');
    INSERT INTO supply_transactions(item_id, txn_type, quantity, unit_cost, created_by_user_id, idempotency_key)
      VALUES (1, 'Receive', 2, 5000, 1, 'legacy-stock-key');
  `);
  const sql = await readFile(new URL(`../prisma/migrations/${migration}/migration.sql`, import.meta.url), "utf8");
  await database.sql.exec(sql);
  const item = (await database.sql.query("SELECT unit_price FROM supply_items WHERE item_id = 1")).rows[0];
  const receipt = (await database.sql.query("SELECT supplier_name, invoice_number, simulated_paid_at FROM stock_receipts WHERE receipt_id = 1")).rows[0];
  const movement = (await database.sql.query("SELECT quantity, unit_cost::text AS unit_cost FROM supply_transactions WHERE item_id = 1")).rows[0];
  assert.equal(item.unit_price, null);
  assert.equal(receipt.supplier_name, "Nhà cung cấp cũ");
  assert.equal(receipt.invoice_number, "HĐ-1");
  assert.equal(receipt.simulated_paid_at, null);
  assert.equal(movement.quantity, 2);
  assert.equal(movement.unit_cost, "5000");
  await assert.rejects(database.sql.exec("UPDATE supply_items SET unit_price = -1 WHERE item_id = 1"));
});
