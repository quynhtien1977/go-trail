import assert from "node:assert/strict";
import { test } from "node:test";
import { createTestDatabase } from "./helpers/test-database.mjs";
import { createManagedVoucher, editManagedVoucher, listManagedVouchers, readManagedVoucher } from "../src/server/services/vouchers.ts";

test("voucher admin persists normalized codes and trip scope, edits and pauses, and audits changes", async () => {
  const fixture = await createTestDatabase();
  const db = fixture.client;
  try {
    const actors = {};
    for (const role of ["Admin", "RouteMgr"]) {
      const row = await db.user.create({ data: { email: `${role}@voucher.test`, full_name: role, role,
        password_hash: "unused", phone: "0901234567" } });
      actors[role] = { user_id: row.user_id, role, auth_version: 0 };
    }
    const trip = await db.trip.create({ data: { name: "Voucher fixture", city: "Test", location_name: "Test",
      length_km: "10", base_price: "600000", description: "Test", schedule_content: "Test" } });
    const payload = { code: " promo5 ", kind: "percent", value: "5", minimum: "0", paused: false, starts_at: null,
      ends_at: null, usage_limit: 5, trip_ids: [trip.trip_id] };
    await assert.rejects(createManagedVoucher(db, actors.RouteMgr, payload), { code: "FORBIDDEN" });
    const entry = await createManagedVoucher(db, actors.Admin, payload);
    assert.deepEqual(await readManagedVoucher(db, actors.Admin, entry.voucher_id), entry);
    await assert.rejects(readManagedVoucher(db, actors.RouteMgr, entry.voucher_id), { code: "FORBIDDEN" });
    await assert.rejects(readManagedVoucher(db, actors.Admin, 999), { code: "NOT_FOUND" });
    assert.equal(entry.code, "PROMO5");
    assert.deepEqual(entry.trip_ids, [trip.trip_id]);
    await assert.rejects(createManagedVoucher(db, actors.Admin, { ...payload, code: "PROMO5" }), { code: "RESOURCE_CONFLICT" });
    assert.deepEqual((await editManagedVoucher(db, actors.Admin, entry.voucher_id, { ...payload, trip_ids: [trip.trip_id] })).trip_ids, [trip.trip_id]);
    assert.equal((await editManagedVoucher(db, actors.Admin, entry.voucher_id, { paused: true })).paused, true);
    const terms = { ...payload };
    delete terms.paused;
    assert.equal((await editManagedVoucher(db, actors.Admin, entry.voucher_id, { ...terms, value: "6" })).paused, true);
    assert.deepEqual((await listManagedVouchers(db, actors.Admin)).map(row => [row.code, row.paused, row.paid_count, row.held_count]),
      [["PROMO5", true, 0, 0]]);
    assert.equal(await db.auditLog.count({ where: { table_name: "vouchers", action: "VoucherChanged" } }), 4);
  } finally { await fixture.close(); }
});
