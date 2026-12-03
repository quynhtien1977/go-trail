import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import readXlsxFile from "read-excel-file/node";
import writeXlsxFile from "write-excel-file/node";
import { createTestDatabase } from "./helpers/test-database.mjs";
import { exportSupplyItems, importSupplyItems, listSupplyItems } from "../src/server/services/inventory.ts";
import {
  ImportFileError, checkSupplyRows, exportFileName, parseCsv, readSheet, supplyColumns, supplyTemplate, toCsv, toTable,
} from "../src/lib/data-transfer.ts";

const row = (name, extra = {}) => ({ name, category: "Drink", unit: "chai", unit_price: null, low_stock_threshold: null, image_url: null, ...extra });
const image = "https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/gotrail-media/supplies/nuoc-suoi.webp";
const failsWith = (code, status) => (error) => error.code === code && error.status === status;

describe("spreadsheet files", () => {
  test("CSV keeps Vietnamese text, quotes separators and neutralises formulas", () => {
    const csv = toCsv({ headers: ["Tên", "Số"], rows: [["Ẫm, \"thực\"", 5], ["=HYPERLINK(1)", null], ["+84901234567", -3], ["@x", 0]] });
    assert.ok(csv.startsWith("﻿Tên,Số\r\n"));
    assert.match(csv, /"Ẫm, ""thực""",5\r\n'=HYPERLINK\(1\),\r\n'\+84901234567,-3\r\n'@x,0/);
    assert.deepEqual(parseCsv(csv)[1], ["Ẫm, \"thực\"", "5"]);
  });

  test("CSV reading detects the separator and multi-line quoted cells", () => {
    assert.deepEqual(parseCsv("a;b\r\n\"x;\n1\";2"), [["a", "b"], ["x;\n1", "2"]]);
    assert.deepEqual(parseCsv("a\tb\n1\t2\n"), [["a", "b"], ["1", "2"]]);
  });

  test("malformed CSV records are rejected rather than importing partial columns", async () => {
    const header = supplyTemplate.headers.join(",") + "\r\n";
    for (const record of ['"Nước uống,Drink,chai', '"Bánh"g,Food,gói', 'Bánh",Food,gói']) {
      await assert.rejects(readSheet(new File([header + record], "vat-tu.csv")), /CSV.*dòng 2/);
    }
  });

  test("an unquoted price with commas cannot create extra columns or change the amount", async () => {
    const csv = "Tên vật tư,Nhóm,Đơn vị tính,Đơn giá (VND)\r\nLương khô,Food,gói,15,000";
    await assert.rejects(readSheet(new File([csv], "vat-tu.csv")), /CSV.*dòng 2/);
    assert.deepEqual(checkSupplyRows(parseCsv(csv.replace("15,000", '"15,000"'))).rows.map(item => item.unit_price), ["15000"]);
  });

  test("the template and an exported list both import without problems", async () => {
    const template = checkSupplyRows([supplyTemplate.headers, ...supplyTemplate.rows]);
    assert.deepEqual(template.problems, []);
    assert.equal(template.rows.length, 3);
    assert.deepEqual(template.rows.map((item) => item.unit_price), ["5000", "15000", null]);
    assert.deepEqual(checkSupplyRows(parseCsv(toCsv(supplyTemplate))), template);
    const buffer = await writeXlsxFile([supplyTemplate.headers, ...supplyTemplate.rows]).toBuffer();
    assert.deepEqual(checkSupplyRows((await readXlsxFile(buffer))[0].data), template);

    const exported = toTable(supplyColumns, [{ item_id: 1, name: "-Dây", category: "Gear", unit: "cái", image_url: image, is_active: true,
      unit_price: "120000", low_stock_threshold: 3, on_hand: 99, created_at: "2026-12-01T18:00:00.000Z" }]);
    assert.equal(exported.rows[0].at(-2), "02/12/2026", "dates use Vietnam time");
    assert.deepEqual(checkSupplyRows(parseCsv(toCsv(exported))).rows,
      [row("-Dây", { category: "Gear", unit: "cái", unit_price: "120000", low_stock_threshold: 3, image_url: image })]);
  });

  test("row checks name the line and reason", () => {
    const { rows, problems } = checkSupplyRows([supplyTemplate.headers, ["Nước", "nước uống", "chai", "", ""], [null, null, null, null],
      ["  NƯỚC ", "Đồ ăn", "chai", null, 1], ["", "Khác", "", -1, -1], ["Gạo", "Food", "kg", null, "1.5"], ["Muối", "Food", "gói", 5000.5, null]]);
    assert.equal(rows.length, 1);
    assert.deepEqual(problems.map((problem) => problem.line), [4, 5, 6, 7]);
    assert.match(problems[0].message, /Trùng tên với dòng 2/);
    assert.match(problems[1].message, /Tên vật tư.*Nhóm.*Đơn vị tính.*Đơn giá.*Ngưỡng/);
    assert.match(problems[3].message, /Đơn giá/, "a decimal price is rejected, not read as 50005");
    const prices = checkSupplyRows([supplyTemplate.headers, ["A", "Food", "kg", "15.000", null], ["B", "Food", "kg", "1,250,000", null]]);
    assert.deepEqual(prices.rows.map((item) => item.unit_price), ["15000", "1250000"], "VND thousands separators");
    const images = checkSupplyRows([supplyTemplate.headers, ["A", "Food", "kg", null, null, image],
      ["B", "Food", "kg", null, null, "https://example.com/a.png"], ["C", "Food", "kg", null, null, image.replace("/supplies/", "/fleet/")]]);
    assert.deepEqual(images.rows.map((item) => item.image_url), [image]);
    assert.deepEqual(images.problems.map((problem) => problem.line), [3, 4]);
    assert.match(images.problems[0].message, /Link hình ảnh/);
    assert.match(checkSupplyRows([["Tên vật tư"]]).problems[0].message, /Thiếu cột Nhóm, Đơn vị tính/);
    assert.match(checkSupplyRows([supplyTemplate.headers]).problems[0].message, /chưa có dòng/);
    const many = checkSupplyRows([supplyTemplate.headers, ...Array.from({ length: 1001 }, (_, i) => [`V${i}`, "Y tế", "hộp", null])]);
    assert.deepEqual([many.rows.length, many.problems.length], [0, 1]);
  });

  test("text prices accept whole VND and consistent thousands grouping without reinterpreting decimals", () => {
    const valid = ["0", "15000", "15.000", "1,250,000", "1 250 000"];
    const invalid = ["15.5", "1,25", "1.250,000", "12 34", ".", "1,"];
    const records = [...valid, ...invalid].map((price, index) => ["Vật tư " + index, "Food", "kg", price]);
    const checked = checkSupplyRows([supplyTemplate.headers, ...records]);
    assert.deepEqual(checked.rows.map((item) => item.unit_price), ["0", "15000", "15000", "1250000", "1250000"]);
    assert.equal(checked.problems.length, invalid.length);
    assert.ok(checked.problems.every((problem) => problem.message.includes("Đơn giá")));
  });

  test("unsupported, oversized and non-UTF-8 files are rejected with a user-facing message", async () => {
    await assert.rejects(readSheet(new File(["x"], "a.xls")), ImportFileError);
    await assert.rejects(readSheet(new File([new Uint8Array(5 * 1024 * 1024 + 1)], "a.csv")), /5 MB/);
    await assert.rejects(readSheet(new File([new Uint8Array([0xff, 0xfe, 0xc3])], "a.csv")), /UTF-8/);
    assert.deepEqual(await readSheet(new File(["a,b\n1,2"], "A.CSV")), [["a", "b"], ["1", "2"]]);
    assert.equal(exportFileName("vat-tu", "csv", new Date("2026-12-01T18:00:00Z")), "vat-tu-2026-12-02.csv");
  });
});

describe("import and export services", () => {
  let database, db, actors;
  before(async () => { database = await createTestDatabase(); db = database.client; });
  after(async () => { await database?.close(); });
  beforeEach(async () => {
    await database.sql.exec("TRUNCATE users, trips, supply_items, supply_transactions, audit_logs RESTART IDENTITY CASCADE");
    actors = {};
    for (const [label, role] of Object.entries({ Admin: "Admin", HRMgr: "HRMgr", RouteMgr: "RouteMgr", Leader: "Leader", Alpha: "Customer", Beta: "Customer" })) {
      const user = await db.user.create({ data: { email: `${label.toLowerCase()}@transfer.example.test`, password_hash: "private-hash",
        full_name: `${label} Nguyen`, phone: "0901234567", role, status: label === "Beta" ? "Locked" : "Active" } });
      actors[label] = { user_id: user.user_id, role, auth_version: 0 };
    }
  });

  test("import creates catalog rows with zero stock, skips existing names and is audited", async () => {
    await db.supplyItem.create({ data: { name: "Nước Suối", category: "Drink", unit: "chai" } });
    const input = { rows: [row("nước  suối", { unit: "thùng" }), row("Áo mưa", { category: "Gear", unit: "cái", unit_price: "85000", low_stock_threshold: 4, image_url: image })] };
    assert.deepEqual(await importSupplyItems(db, actors.HRMgr, input), { created: 1, skipped: ["nước suối"] });
    assert.deepEqual(await importSupplyItems(db, actors.Admin, input), { created: 0, skipped: ["nước suối", "Áo mưa"] });
    const items = (await listSupplyItems(db, actors.HRMgr)).items;
    assert.deepEqual(items.map((item) => [item.name, item.unit, item.unit_price, item.on_hand, item.low_stock_threshold, item.image_url]),
      [["Nước Suối", "chai", null, 0, null, null], ["Áo mưa", "cái", "85000", 0, 4, image]]);
    assert.equal(await db.supplyTransaction.count(), 0);
    const audits = await db.auditLog.findMany();
    assert.deepEqual(audits.map((log) => [log.action, log.table_name, log.record_id, log.user_id]),
      [["SupplyItemCreated", "supply_items", String(items[1].item_id), actors.HRMgr.user_id]]);
  });

  test("a full-size import fits one transaction", async () => {
    const rows = Array.from({ length: 1000 }, (_, index) => row(`Vật tư ${index}`));
    assert.equal((await importSupplyItems(db, actors.HRMgr, { rows })).created, 1000);
    assert.equal(await db.auditLog.count({ where: { action: "SupplyItemCreated" } }), 1000);
    await assert.rejects(importSupplyItems(db, actors.HRMgr, { rows: [...rows, row("x")] }), failsWith("INVALID_INPUT", 422));
  });

  test("one bad row, a duplicate or a stock column rejects the whole import", async () => {
    for (const rows of [[], [row("A"), row("")], [row("A"), row(" a ")], [row("A"), { ...row("B"), quantity: 9 }],
      [row("A", { category: "Other" })], [row("A", { low_stock_threshold: -1 })], [row("A", { unit_price: "1.5" })], [row("A", { unit_price: 5000 })], [row("A", { image_url: "https://example.com/a.png" })], [row("A\u0000b")]]) {
      await assert.rejects(importSupplyItems(db, actors.HRMgr, { rows }), failsWith("INVALID_INPUT", 422));
    }
    assert.equal(await db.supplyItem.count(), 0);
  });

  test("only HRMgr and Admin import or export supplies", async () => {
    for (const role of ["RouteMgr", "Leader", "Alpha"]) {
      await assert.rejects(importSupplyItems(db, actors[role], { rows: [row("A")] }), failsWith("FORBIDDEN", 403));
      await assert.rejects(exportSupplyItems(db, actors[role], {}), failsWith("FORBIDDEN", 403));
    }
    assert.equal(await db.supplyItem.count(), 0);
  });

  test("supply export honours ids or filters, includes stock and refuses more than 5.000 rows", async () => {
    await importSupplyItems(db, actors.HRMgr, { rows: Array.from({ length: 60 }, (_, index) => row(`V${index}`, { category: index % 2 ? "Food" : "Drink" })) });
    await db.supplyItem.update({ where: { item_id: 1 }, data: { is_active: false } });
    await db.supplyTransaction.create({ data: { item_id: 2, txn_type: "Receive", quantity: 7, created_by_user_id: actors.HRMgr.user_id, idempotency_key: "transfer-receive-0001" } });
    assert.equal((await exportSupplyItems(db, actors.HRMgr, {})).length, 60, "all rows, not one list page");
    assert.equal((await exportSupplyItems(db, actors.Admin, { category: "Drink", is_active: true })).length, 29);
    assert.deepEqual((await exportSupplyItems(db, actors.HRMgr, { ids: [2, 1, 9999] })).map((item) => [item.item_id, item.on_hand]), [[1, 0], [2, 7]]);
    for (const input of [{ ids: [] }, { ids: [1], category: "Food" }, { page: 1 }, { ids: Array.from({ length: 501 }, (_, i) => i + 1) }]) {
      await assert.rejects(exportSupplyItems(db, actors.HRMgr, input), failsWith("INVALID_INPUT", 422));
    }
    await database.sql.exec("INSERT INTO supply_items (name, category, unit) SELECT 'bulk ' || n, 'Food', 'kg' FROM generate_series(1, 4941) n");
    await assert.rejects(exportSupplyItems(db, actors.HRMgr, {}), failsWith("EXPORT_TOO_LARGE", 422));
  });
});
