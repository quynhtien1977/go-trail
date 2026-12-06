import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  AUDIT_ACTIONS, DEPARTURE_STATUS_LABELS, FINANCE_CHECKIN_DEFS, FINANCE_DEPARTURE_DEFS, FINANCE_INVOICE_DEFS,
  FINANCE_STOCK_RECEIPT_DEFS, FINANCE_TICKET_DEFS, FINANCE_TOP_OPTIONS, SETTING_FIELDS, VEHICLE_STATUS_LABELS,
  auditClient, auditObjectLabel, auditSearchParams, barHeightPercent, buildAnnualDonutSlices, buildChartScale,
  changedSettings, dailySeries, describeAuditChange, describeSettingFailure, financeWindowLabel, formatMillions,
  formatMoney, formatStatisticsTripName, formatVndAxisTick, formatVndCompact, growth, isUnauthorizedError,
  isUnauthorizedLoad, minimumLeaders, nextFinanceLimit, normalizeActivityCounts, normalizePaymentActivity,
  parseAuditUserId, parseVnd, percent, periodRange, previousRange, ratioPercent, routeBreakdown, settingValuesFrom,
  settingsClient, shortenChartLabel, sumVnd, validRecordId, validateSetting, validateSettings, vietnamDate,
  watchUnauthorized,
} from "../src/lib/admin-insights-ui.ts";
import { dashboardClient } from "../src/lib/admin-insights-ui.ts";
import { AccountClientError } from "../src/lib/customer-account-ui.ts";

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
const metrics = (ticket_revenue) => ({
  ticket_revenue, received: ticket_revenue, surplus: "0", needs_review_amount: "0",
  needs_review_count: 0, pending: 0, paid: 0, expired: 0
});

test("statistics removes known route prefixes while preserving the destination", () => {
  assert.equal(formatStatisticsTripName("Trekking Núi Bà Đen"), "Núi Bà Đen");
  assert.equal(formatStatisticsTripName("Hiking & Cycling Vườn Quốc Gia Cát Tiên"), "Vườn Quốc Gia Cát Tiên");
  assert.equal(formatStatisticsTripName("TRAIL BUS – Trekking Núi Chứa Chan"), "Núi Chứa Chan");
  assert.equal(formatStatisticsTripName("Đỉnh Lang Biang - Trekking mùa mây"), "Đỉnh Lang Biang - Trekking mùa mây");
  assert.equal(formatStatisticsTripName("Trekking"), "Trekking");
});

test("report periods use Vietnam dates and a same-length previous window", () => {
  const now = new Date("2026-10-30T18:30:00.000Z"); // 31/10 01:30 in Vietnam
  assert.equal(vietnamDate(now), "2026-10-31");
  assert.deepEqual(periodRange("today", now), { from: "2026-10-31", to: "2026-10-31" });
  assert.deepEqual(periodRange("7d", now), { from: "2026-10-25", to: "2026-10-31" });
  assert.deepEqual(periodRange("month", now), { from: "2026-10-01", to: "2026-10-31" });
  assert.deepEqual(previousRange({ from: "2026-10-01", to: "2026-10-31" }), { from: "2026-08-31", to: "2026-09-30" });
});

test("daily series fills missing days and route breakdown adds up without losing VND BigInt precision", () => {
  const report = { group_by: "day", totals: metrics("300"), groups: [{ bucket: "2026-10-02", ...metrics("300") }] };
  assert.deepEqual(dailySeries({ from: "2026-10-01", to: "2026-10-03" }, report).map((day) => day.amount), ["0", "300", "0"]);
  const byTrip = {
    group_by: "trip", totals: metrics("1000"), groups: [
      { bucket: "1", ...metrics("400") }, { bucket: "2", ...metrics("300") }, { bucket: "3", ...metrics("150") },
      { bucket: "4", ...metrics("100") }, { bucket: "5", ...metrics("50") }, { bucket: "6", ...metrics("0") },
    ]
  };
  const rows = routeBreakdown(byTrip, new Map([[1, "Tà Năng"]]));
  assert.deepEqual(rows.map((row) => row.label), ["Tà Năng", "Tuyến #2", "Tuyến #3", "Tuyến #4", "Các tuyến khác"]);
  assert.equal(sumVnd(rows.map((row) => row.amount)), "1000");
  assert.equal(percent(1, 3), "33,3%");
  assert.equal(growth(114, 100), "+14%");
  assert.equal(growth(10, 0), null);

  // Exceeds Number.MAX_SAFE_INTEGER (9007199254740991) without rounding to 9007199254740992.
  const largeReport = {
    group_by: "day", totals: metrics("9007199254740995"), groups: [
      { bucket: "2026-10-01", ...metrics("9007199254740993") },
      { bucket: "2026-10-02", ...metrics("2") },
    ]
  };
  const largeDays = dailySeries({ from: "2026-10-01", to: "2026-10-02" }, largeReport);
  assert.deepEqual(largeDays.map((day) => day.amount), ["9007199254740993", "2"]);
  assert.equal(sumVnd(largeDays.map((day) => day.amount)), "9007199254740995");
  assert.equal(formatMoney(largeDays[0].amount), "9.007.199.254.740.993 ₫");

  const largeByTrip = {
    group_by: "trip", totals: metrics("9007199254740999"), groups: [
      { bucket: "1", ...metrics("9007199254740993") },
      { bucket: "2", ...metrics("2") },
      { bucket: "3", ...metrics("2") },
      { bucket: "4", ...metrics("1") },
      { bucket: "5", ...metrics("1") },
    ]
  };
  const largeRoutes = routeBreakdown(largeByTrip, new Map([[1, "Siêu tuyến"]]));
  assert.equal(largeRoutes[0].amount, "9007199254740993");
  assert.equal(sumVnd(largeRoutes.map((row) => row.amount)), "9007199254740999");
  assert.equal(ratioPercent(largeRoutes[0].amount, largeByTrip.totals.ticket_revenue), 99.9);
  assert.equal(formatMillions("30400000"), "30,4tr");
  assert.equal(formatMillions("9007199254740993"), "9.007.199.254,7tr");
  assert.equal(growth("9007199254740993", "9007199254740993"), "0%");
});

test("settings use the server ranges and send only a normalized value", async () => {
  const values = settingValuesFrom([{ setting_key: "SEAT_TTL_MINUTES", setting_value: " 20 " }]);
  assert.deepEqual(values, { SEAT_TTL_MINUTES: "20", MAX_SEATS_PER_INVOICE: "10", LEADER_RATIO: "15" });
  assert.deepEqual(SETTING_FIELDS.map((field) => [field.key, field.min, field.max]),
    [["SEAT_TTL_MINUTES", 1, 120], ["MAX_SEATS_PER_INVOICE", 1, 50], ["LEADER_RATIO", 1, 100]]);
  assert.match(validateSetting(SETTING_FIELDS[0], "121"), /từ 1 đến 120 phút/);
  assert.match(validateSetting(SETTING_FIELDS[0], "1.5"), /số nguyên/);
  assert.deepEqual(Object.keys(validateSettings({ ...values, MAX_SEATS_PER_INVOICE: "0" })), ["MAX_SEATS_PER_INVOICE"]);
  assert.deepEqual(changedSettings(values, { ...values, LEADER_RATIO: "015" }), []);
  assert.equal(minimumLeaders(32, 15), 3);
  assert.match(describeSettingFailure("LEADER_RATIO", "RESOURCE_CONFLICT", 409), /thiếu Leader/);

  let call;
  globalThis.fetch = async (url, init) => { call = { url, init }; return Response.json({ data: { setting_key: "LEADER_RATIO", setting_value: "12" } }); };
  await settingsClient.update("LEADER_RATIO", "012");
  assert.equal(call.url, "/api/admin/settings/LEADER_RATIO");
  assert.equal(call.init.method, "PATCH");
  assert.deepEqual(JSON.parse(call.init.body), { setting_value: "12" });
});

test("audit labels cover the server allowlist and changes render from the event", () => {
  assert.deepEqual([...AUDIT_ACTIONS].sort(), [
    "AccountStatusChanged", "CustomerAccountDeleted", "DepartureOwnerChanged", "DeparturePriceChanged", "DepartureStatusChanged", "FarePolicyChanged", "InternalAccountCreated", "InternalAccountDeleted",
    "InternalAccountUpdated", "LeaderAccountCreated", "MoneyRecorded", "RoleChanged",
    "SettingChanged", "StockReceiptChanged", "SupplierCreated", "SupplierDeleted", "SupplierRestored", "SupplyIssued",
    "SupplyItemCreated", "SupplyItemDeleted", "SupplyItemRestored", "SupplyItemUpdated", "SupplyReceived", "SupplyReturned",
    "TripAvailabilityChanged", "TripCreated", "TripPriceChanged", "TripPromotionChanged", "VehicleStatusChanged", "VoucherChanged",
  ]);
  assert.equal(describeAuditChange({ action: "RoleChanged", event: { action: "RoleChanged", from: "Customer", to: "RouteMgr" } }).summary,
    "Khách hàng → Quản lý tuyến");
  assert.equal(describeAuditChange({ action: "SettingChanged", event: { action: "SettingChanged", record_id: "SEAT_TTL_MINUTES", from: "15", to: "20" } }).after,
    "20 phút");
  assert.match(describeAuditChange({
    action: "DepartureStatusChanged",
    event: { action: "DepartureStatusChanged", from: "Open", to: "Closed", source: "cron", reason: "deadline" }
  }).summary, /tự động: tới hạn chốt bán/);
  assert.equal(describeAuditChange({ action: "MoneyRecorded", event: { action: "MoneyRecorded", amount: "3180000" } }).before, undefined);
  assert.equal(describeAuditChange({ action: "StockReceiptChanged", event: { change: "posted" } }).summary, "Duyệt nhập kho");
  assert.equal(describeAuditChange({ action: "StockReceiptChanged", event: { change: "deleted" } }).summary, "Xóa phiếu nháp");
  assert.equal(describeAuditChange({ action: "RoleChanged", event: null }).summary, "Không đọc được chi tiết");
  assert.equal(auditObjectLabel({ table_name: "system_settings", record_id: "LEADER_RATIO" }), "Số khách cho mỗi Leader");
  assert.equal(auditObjectLabel({ table_name: "users", record_id: "42" }), "Tài khoản #42");
  assert.equal(auditObjectLabel({ table_name: "suppliers", record_id: "2" }), "Nhà cung cấp #2");
});

test("audit query sends only set, valid parameters and actor lookup covers all roles across pages", async () => {
  const now = new Date("2026-10-30T10:00:00.000Z");
  assert.equal(String(auditSearchParams({ page: 1, pageSize: 20, range: "all" }, now)), "page=1&pageSize=20");
  const params = auditSearchParams({ page: 2, pageSize: 20, range: "7d", recordId: "#42", userId: 3, action: "RoleChanged", table: "users" }, now);
  assert.equal(params.get("record_id"), "42");
  assert.equal(params.get("user_id"), "3");
  assert.equal(params.get("table_name"), "users");
  assert.equal(params.get("from"), "2026-10-23T10:00:00.000Z");
  assert.equal(auditSearchParams({ page: 1, pageSize: 20, range: "all", recordId: "a b" }, now).has("record_id"), false);
  assert.equal(validRecordId("LEADER_RATIO"), true);
  assert.equal(validRecordId("x;y"), false);

  assert.deepEqual(parseAuditUserId(""), { valid: true });
  assert.deepEqual(parseAuditUserId("#51"), { valid: true, value: 51 });
  assert.equal(parseAuditUserId("0").valid, false);
  assert.equal(parseAuditUserId("2147483648").valid, false);
  assert.equal(parseAuditUserId("abc").valid, false);

  const requestedUrls = [];
  globalThis.fetch = async (url) => {
    requestedUrls.push(url);
    const parsed = new URL(url, "http://127.0.0.1");
    assert.equal(parsed.searchParams.has("role"), false);
    const page = Number(parsed.searchParams.get("page") ?? "1");
    if (page === 1) {
      return Response.json({
        data: {
          items: [
            { user_id: 1, full_name: "Cựu nhân viên", email: "ex@gotrail.vn", phone: "0901000001", role: "Customer", status: "Active", created_at: "2026-01-01T00:00:00.000Z", is_staff: false },
          ],
          pagination: { page: 1, pageSize: 50, totalItems: 51, totalPages: 2 },
        },
      });
    }
    return Response.json({
      data: {
        items: [
          { user_id: 51, full_name: "Admin thứ 51", email: "a51@gotrail.vn", phone: "0901000051", role: "Admin", status: "Active", created_at: "2026-01-01T00:00:00.000Z", is_staff: false },
        ],
        pagination: { page: 2, pageSize: 50, totalItems: 51, totalPages: 2 },
      },
    });
  };
  const lookup = await auditClient.actors({ maxPages: 10 });
  assert.equal(requestedUrls.length, 2);
  assert.equal(lookup.truncated, false);
  assert.equal(lookup.totalItems, 51);
  assert.deepEqual(lookup.items.map((u) => [u.user_id, u.role]), [[51, "Admin"], [1, "Customer"]]);

  globalThis.fetch = async () => Response.json({ error: { code: "UNAUTHENTICATED", message: "Nope" } }, { status: 401 });
  await assert.rejects(auditClient.actors(), { status: 401, code: "UNAUTHENTICATED" });

  assert.equal(isUnauthorizedError(new AccountClientError(401, "UNAUTHENTICATED", "")), true);
  assert.equal(isUnauthorizedError(new AccountClientError(503, "UNAVAILABLE", "")), false);
  assert.equal(isUnauthorizedLoad({ phase: "error", status: 401, code: "REQUEST_FAILED" }), true);
  assert.equal(isUnauthorizedLoad({ phase: "error", status: 500, code: "UNAUTHENTICATED" }), true);
  assert.equal(isUnauthorizedLoad({ phase: "error", status: 503, code: "UNAVAILABLE" }), false);
  assert.equal(isUnauthorizedLoad({ phase: "ready" }), false);
});

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

test("watchUnauthorized fires on late 401 after 503 rejects Promise.all and respects AbortSignal", async () => {
  const err503 = new AccountClientError(503, "UNAVAILABLE", "Service unavailable");
  const err401 = new AccountClientError(401, "UNAUTHENTICATED", "Revoked");
  const err500 = new AccountClientError(500, "INTERNAL", "Server error");

  // (a) 503 settles first -> Promise.all rejects 503, then deferred 401 settles -> callback must still fire once
  const d401Late = deferred();
  const controllerA = new AbortController();
  let callsA = 0;
  await assert.rejects(
    Promise.all([
      watchUnauthorized(Promise.reject(err503), controllerA.signal, () => { callsA += 1; }),
      watchUnauthorized(d401Late.promise, controllerA.signal, () => { callsA += 1; }),
    ]),
    { status: 503 },
  );
  assert.equal(callsA, 0);
  d401Late.reject(err401);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(callsA, 1);

  // (b) 401 settles immediately while sibling promise stays pending -> callback fires immediately
  const pendingSibling = deferred();
  const controllerB = new AbortController();
  let callsB = 0;
  await assert.rejects(
    Promise.all([
      watchUnauthorized(Promise.reject(err401), controllerB.signal, () => { callsB += 1; }),
      watchUnauthorized(pendingSibling.promise, controllerB.signal, () => { callsB += 1; }),
    ]),
    { status: 401 },
  );
  assert.equal(callsB, 1);
  controllerB.abort();
  pendingSibling.resolve(0);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(callsB, 1);

  // (c) Non-401 failures (503 + 500) never trigger unauthorized callback
  const controllerC = new AbortController();
  let callsC = 0;
  await assert.rejects(
    Promise.all([
      watchUnauthorized(Promise.reject(err503), controllerC.signal, () => { callsC += 1; }),
      watchUnauthorized(Promise.reject(err500), controllerC.signal, () => { callsC += 1; }),
    ]),
    { status: 503 },
  );
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(callsC, 0);

  // (d) Delayed 401 after AbortController.abort() (e.g. old actorKey unmounted) must NOT trigger callback
  const dStale401 = deferred();
  const controllerD = new AbortController();
  let callsD = 0;
  const staleAll = Promise.all([
    watchUnauthorized(dStale401.promise, controllerD.signal, () => { callsD += 1; }),
  ]);
  controllerD.abort();
  dStale401.reject(err401);
  await assert.rejects(staleAll, { status: 401 });
  assert.equal(callsD, 0);
});

test("finance chart formatters, scale ticks, label shortening, and activity normalizers", () => {
  assert.equal(formatVndCompact("0"), "0 ₫");
  assert.equal(formatVndCompact("750"), "750 ₫");
  assert.equal(formatVndCompact("150000"), "150 nghìn");
  assert.equal(formatVndCompact("75542000"), "75,5 tr");
  assert.equal(formatVndCompact("333331982"), "333,3 tr");
  assert.equal(formatVndCompact("1250000000"), "1,3 tỷ");
  assert.equal(formatVndCompact("-2500000"), "-2,5 tr");

  assert.equal(shortenChartLabel("Cát Tiên", 14), "Cát Tiên");
  assert.equal(
    shortenChartLabel("Hành trình chinh phục đỉnh Bù Gia Mập và thác Đắk Mai", 16),
    "Hành trình…",
  );
  assert.equal(shortenChartLabel("SieuDaiKhongCoKhoangTrangNaoHet", 10), "SieuDaiKh…");

  const emptyScale = buildChartScale(["0", "0"]);
  assert.equal(emptyScale.max, BigInt(0));
  assert.equal(emptyScale.ticks.length, 1);
  assert.equal(barHeightPercent("0", emptyScale.max), 0);

  const scale = buildChartScale(["333331982", "500000"]);
  assert.equal(scale.max, BigInt("400000000"));
  assert.deepEqual(scale.ticks.map(tick => tick.bottomPercent), [0, 25, 50, 75, 100]);
  assert.equal(barHeightPercent("500000", scale.max), 0.1);
  assert.equal(barHeightPercent("333331982", scale.max), 83.3);

  const quarterScale = buildChartScale(["553600000", "406300000", "452900000", "370300000"]);
  assert.deepEqual(quarterScale.ticks.map(tick => formatVndAxisTick(tick.value)),
    ["0 ₫", "100 tr", "200 tr", "300 tr", "400 tr", "500 tr", "600 tr"]);
  assert.equal(formatVndAxisTick(BigInt("1250000000")), "1,25 tỷ");
  assert.equal(formatVndAxisTick(BigInt("2000000000000000")), "2 triệu tỷ");
  const largeScale = buildChartScale(["9007199254740993"]);
  assert.equal(largeScale.max, BigInt("10000000000000000"));
  assert.equal(largeScale.ticks[1].value, BigInt("2000000000000000"));
  assert.deepEqual(buildChartScale(["1"]).ticks.map(tick => tick.value), [BigInt(0), BigInt(1)]);

  assert.equal(financeWindowLabel({ year: null, period: "year", columns: [] }), "Ba năm gần nhất");
  assert.equal(financeWindowLabel({ year: 2026, period: "year", columns: [] }), "Cả năm 2026");
  assert.equal(financeWindowLabel({ year: 2026, period: "quarter", columns: [] }), "Năm 2026 · Theo quý");
  assert.equal(
    financeWindowLabel({
      year: 2026,
      period: "month",
      columns: [
        { label: "Tháng 10", first_month: 10, last_month: 10 },
        { label: "Tháng 12", first_month: 12, last_month: 12 },
      ],
    }),
    "Năm 2026 · Tháng 10 – Tháng 12",
  );

  // Missing 0-count statuses must be filled in explicit priority order without losing extra keys.
  const receipts = normalizeActivityCounts(
    [{ status: "Draft", count: 2 }, { status: "Posted", count: 4 }],
    FINANCE_STOCK_RECEIPT_DEFS,
  );
  assert.deepEqual(
    receipts.map((item) => [item.status, item.count]),
    [["Pending", 0], ["Returned", 0], ["Draft", 2], ["Posted", 4]],
  );

  const invoices = normalizeActivityCounts(
    [{ status: "Expired", count: 3 }, { status: "Custom", count: 1 }],
    FINANCE_INVOICE_DEFS,
  );
  assert.deepEqual(
    invoices.map((item) => [item.status, item.count]),
    [["Pending", 0], ["Paid", 0], ["Expired", 3], ["Cancelled", 0], ["Custom", 1]],
  );

  const checkIns = normalizeActivityCounts([{ status: "CheckedIn", count: 5 }], FINANCE_CHECKIN_DEFS);
  assert.deepEqual(checkIns.map((item) => [item.status, item.count]), [["Pending", 0], ["CheckedIn", 5], ["Absent", 0]]);

  const payments = normalizePaymentActivity([{ status: "Success", count: 9, amount: "9007199254740993" }]);
  assert.deepEqual(
    payments.map((item) => ({ status: item.status, count: item.count, amount: item.amount })),
    [
      { status: "NeedsReview", count: 0, amount: "0" },
      { status: "Success", count: 9, amount: "9007199254740993" },
    ],
  );
});

test("finance Top-N helpers step limits cleanly and forward limit query params", async () => {
  assert.deepEqual([...FINANCE_TOP_OPTIONS], [5, 10, 20]);
  assert.equal(nextFinanceLimit(5), 10);
  assert.equal(nextFinanceLimit(10), 20);
  assert.equal(nextFinanceLimit(20), 30);
  assert.equal(nextFinanceLimit(30), 40);
  assert.equal(nextFinanceLimit(40), 50);
  assert.equal(nextFinanceLimit(50), null);

  let requestedUrl = "";
  globalThis.fetch = async (url) => {
    requestedUrl = String(url);
    return Response.json({ data: { ok: true } });
  };
  await dashboardClient.finance({ year: 2026, group: "trip", period: "quarter", startMonth: 1, months: 3, page: 1, limit: 20 });
  assert.equal(requestedUrl, "/api/admin/reports/finance?year=2026&group_by=trip&period=quarter&page=1&limit=20");

  assert.equal(DEPARTURE_STATUS_LABELS.Closed, "Đã đóng bán");
  assert.equal(DEPARTURE_STATUS_LABELS.Confirmed, "Đã xác nhận chạy");
  assert.match(DEPARTURE_STATUS_LABELS.Cancelled, /Dữ liệu cũ/);
  assert.equal(VEHICLE_STATUS_LABELS.Maintenance, "Bảo dưỡng");
  assert.equal(FINANCE_TICKET_DEFS.find((d) => d.status === "Pending")?.label, "Giữ ghế · chờ thanh toán");
  assert.equal(FINANCE_TICKET_DEFS.find((d) => d.status === "Cancelled")?.label, "Không còn hiệu lực");
  assert.equal(FINANCE_INVOICE_DEFS.find((d) => d.status === "Cancelled")?.omitIfZero, true);
  assert.equal(FINANCE_DEPARTURE_DEFS.find((d) => d.status === "Cancelled")?.omitIfZero, true);
  assert.equal(FINANCE_DEPARTURE_DEFS.find((d) => d.status === "Rescheduled")?.omitIfZero, true);
});

test("buildAnnualDonutSlices uses the active grouping and expanded limit with exact VND totals", () => {
  const empty = buildAnnualDonutSlices({ label: "2024", total: "0", other_amount: "0", items: [] }, "trip");
  assert.equal(empty.slices.length, 0);

  const single = buildAnnualDonutSlices({
    label: "2025",
    total: "42000000",
    other_amount: "0",
    items: [{ id: 1, label: "Trekking Núi Bà Đen", amount: "42000000" }],
  }, "trip");
  assert.equal(single.slices.length, 1);
  assert.equal(single.slices[0].label, "Núi Bà Đen");
  assert.equal(single.slices[0].percentLabel, "100%");

  const exactFive = buildAnnualDonutSlices({
    label: "2026",
    total: "150",
    other_amount: "0",
    items: [1, 2, 3, 4, 5].map((id) => ({ id, label: `Tuyến ${id}`, amount: String(id * 10) })),
  }, "trip");
  assert.equal(exactFive.slices.length, 5);
  assert.equal(sumVnd(exactFive.slices.map((s) => s.amount)), "150");

  const many = buildAnnualDonutSlices({
    label: "2026",
    total: "9007199254741999",
    other_amount: "810",
    items: [
      { id: 1, label: "Khách 1", amount: "9007199254740000" },
      { id: 2, label: "Khách 2", amount: "400" },
      { id: 3, label: "Khách 3", amount: "300" },
      { id: 4, label: "Khách 4", amount: "200" },
      { id: 5, label: "Khách 5", amount: "100" },
      { id: 6, label: "Khách 6", amount: "99" },
      { id: 7, label: "Khách 7", amount: "90" },
    ],
  }, "customer");
  assert.equal(many.slices.length, 8);
  assert.equal(many.slices[7].key, "other");
  assert.equal(many.slices[7].label, "Các khách hàng khác");
  assert.equal(many.slices[7].amount, "810");
  assert.equal(parseVnd(sumVnd(many.slices.map((s) => s.amount))), BigInt("9007199254741999"));
});
