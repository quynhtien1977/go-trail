import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { createServer } from "node:net";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createTestDatabase } from "../helpers/test-database.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../..");
const require = createRequire(import.meta.url);
const { hash } = require("bcryptjs");

const PASSWORD = "PreviewAdmin1234!";
const SHOTS = path.join(repoRoot, ".tmp", "q04-browser-shots");
mkdirSync(SHOTS, { recursive: true });

function loadPlaywright() {
  if (process.env.PLAYWRIGHT_PATH) return require(process.env.PLAYWRIGHT_PATH);
  try {
    return require("playwright");
  } catch { /* fall through to npx cache */ }
  const npxRoot = path.join(process.env.LOCALAPPDATA ?? "", "npm-cache", "_npx");
  if (npxRoot && existsSync(npxRoot)) {
    for (const dir of readdirSync(npxRoot)) {
      const candidate = path.join(npxRoot, dir, "node_modules", "playwright", "index.js");
      if (existsSync(candidate)) return require(candidate);
    }
  }
  throw new Error("Playwright package not found. Install playwright or set PLAYWRIGHT_PATH.");
}

function findChromiumExecutable() {
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) return process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  const bases = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    path.join(process.env.LOCALAPPDATA ?? "", "ms-playwright"),
    path.join(process.env.HOME ?? "", ".cache", "ms-playwright"),
  ].filter(Boolean);
  for (const base of bases) {
    if (!existsSync(base)) continue;
    for (const entry of readdirSync(base).sort().reverse()) {
      const winShell = path.join(base, entry, "chrome-headless-shell-win64", "chrome-headless-shell.exe");
      if (existsSync(winShell)) return winShell;
      const winChrome = path.join(base, entry, "chrome-win64", "chrome.exe");
      if (existsSync(winChrome)) return winChrome;
      const linuxShell = path.join(base, entry, "chrome-headless-shell-linux64", "chrome-headless-shell");
      if (existsSync(linuxShell)) return linuxShell;
    }
  }
  return undefined;
}

async function allocatePort() {
  const srv = createServer();
  srv.listen(0, "127.0.0.1");
  await once(srv, "listening");
  const address = srv.address();
  const port = typeof address === "object" && address ? address.port : 0;
  srv.close();
  await once(srv, "close");
  return port;
}

async function seedFixture(db) {
  const passwordHash = await hash(PASSWORD, 10);
  const admins = [];
  const adminMain = await db.user.create({
    data: { email: "admin@q04.test", password_hash: passwordHash, full_name: "Quản trị viên chính", phone: "0901000001", role: "Admin" },
  });
  admins.push(adminMain);
  await db.user.createMany({
    data: Array.from({ length: 51 }, (_, i) => {
      const n = String(i + 2).padStart(2, "0");
      return { email: `admin${n}@q04.test`, password_hash: passwordHash, full_name: `Admin phụ ${n}`, phone: `09010001${n}`, role: "Admin" };
    }),
  });
  for (let i = 2; i <= 8; i += 1) {
    const n = String(i).padStart(2, "0");
    admins.push(await db.user.findUniqueOrThrow({ where: { email: `admin${n}@q04.test` } }));
  }
  const admin52 = await db.user.findUniqueOrThrow({ where: { email: "admin52@q04.test" } });
  const exStaff = await db.user.create({
    data: { email: "exstaff@q04.test", password_hash: passwordHash, full_name: "Cựu nhân viên Hạ Quyền", phone: "0909888777", role: "Customer" },
  });
  const customer = await db.user.create({
    data: { email: "khach@q04.test", password_hash: passwordHash, full_name: "Khách hàng Test", phone: "0912345678", role: "Customer" },
  });

  await db.systemSetting.createMany({
    data: [
      { setting_key: "SEAT_TTL_MINUTES", setting_value: "15", description: "Giữ ghế" },
      { setting_key: "MAX_SEATS_PER_INVOICE", setting_value: "10", description: "Tối đa ghế/hóa đơn" },
      { setting_key: "LEADER_RATIO", setting_value: "15", description: "Tỉ lệ Leader" },
    ],
    skipDuplicates: true,
  });

  const trip1 = await db.trip.create({
    data: { name: "Tà Năng - Phan Dũng", city: "Lâm Đồng", location_name: "Tà Năng", length_km: "30.00", base_price: "500000", description: "Test", schedule_content: "Test" },
  });
  const trip2 = await db.trip.create({
    data: { name: "Bù Gia Mập Đại Ngàn", city: "Bình Phước", location_name: "Bù Gia Mập", length_km: "18.00", base_price: "900000", description: "Test", schedule_content: "Test" },
  });
  const dep1 = await db.departure.create({
    data: {
      trip_id: trip1.trip_id, status: "Open", min_passengers: 2, invoice_owner_user_id: adminMain.user_id,
      departure_date: new Date(Date.now() + 7 * 86400_000), booking_deadline: new Date(Date.now() + 5 * 86400_000),
    },
  });
  const dep2 = await db.departure.create({
    data: {
      trip_id: trip2.trip_id, status: "Confirmed", min_passengers: 2, invoice_owner_user_id: adminMain.user_id,
      departure_date: new Date(Date.now() + 10 * 86400_000), booking_deadline: new Date(Date.now() + 6 * 86400_000),
    },
  });

  const yesterday = new Date(Date.now() - 25 * 3600_000);
  const twoDaysAgo = new Date(Date.now() - 48 * 3600_000);
  const today = new Date();

  const yestInv = await db.invoice.create({
    data: { customer_id: customer.user_id, departure_id: dep1.departure_id, payment_code: "YEST01", total_amount: "500000", status: "Paid", expires_at: yesterday, created_at: yesterday },
  });
  await db.payment.create({
    data: { invoice_id: yestInv.invoice_id, amount: "500000", transaction_id: "TX-TODAY-01", reference_code: "YEST01", status: "Success", raw_payload: "{}", created_at: today },
  });
  await db.payment.create({
    data: { invoice_id: null, amount: "350000", transaction_id: "TX-REVIEW-01", reference_code: "UNKNOWN99", status: "NeedsReview", raw_payload: "{}", created_at: today },
  });

  // 100 * 90071992547409 + 93 = 9007199254740993 (past Number.MAX_SAFE_INTEGER)
  for (let i = 0; i < 101; i += 1) {
    const amt = i < 100 ? "90071992547409" : "93";
    const inv = await db.invoice.create({
      data: { customer_id: customer.user_id, departure_id: dep2.departure_id, payment_code: `BIG${i}`, total_amount: amt, status: "Paid", expires_at: twoDaysAgo, created_at: twoDaysAgo },
    });
    await db.payment.create({
      data: { invoice_id: inv.invoice_id, amount: amt, transaction_id: `TX-BIG-${i}`, reference_code: `BIG${i}`, status: "Success", raw_payload: "{}", created_at: twoDaysAgo },
    });
  }

  await db.auditLog.createMany({
    data: [
      {
        user_id: null, action: "DepartureStatusChanged", table_name: "departures", record_id: String(dep1.departure_id),
        description: JSON.stringify({ action: "DepartureStatusChanged", record_id: dep1.departure_id, from: "Open", to: "Closed", source: "cron", reason: "deadline" }),
        created_at: new Date(Date.now() - 3600_000),
      },
      {
        user_id: exStaff.user_id, action: "SettingChanged", table_name: "system_settings", record_id: "LEADER_RATIO",
        description: JSON.stringify({ action: "SettingChanged", record_id: "LEADER_RATIO", from: "15", to: "20" }),
        created_at: new Date(Date.now() - 7200_000),
      },
      {
        user_id: admin52.user_id, action: "RoleChanged", table_name: "users", record_id: String(exStaff.user_id),
        description: JSON.stringify({ action: "RoleChanged", record_id: exStaff.user_id, from: "RouteMgr", to: "Customer" }),
        created_at: new Date(Date.now() - 10800_000),
      },
    ],
  });

  return { admins, admin52 };
}

async function startNextServer(port, connectionString) {
  const child = spawn(process.execPath, [
    "--import", "./tests/helpers/preload-redis.mjs",
    "node_modules/next/dist/bin/next", "dev", "--hostname", "127.0.0.1", "--port", String(port),
  ], {
    cwd: repoRoot,
    env: {
      ...process.env,
      NODE_ENV: "development",
      DATABASE_URL: connectionString,
      DIRECT_URL: connectionString,
      AUTH_SECRET: randomBytes(32).toString("hex"),
      NEXTAUTH_URL: `http://127.0.0.1:${port}`,
      UPSTASH_REDIS_REST_URL: "",
      UPSTASH_REDIS_REST_TOKEN: "",
      GO_TRAIL_MOCK_REDIS: "1",
      SEPAY_API_KEY: randomBytes(24).toString("hex"),
      CRON_SECRET: randomBytes(24).toString("hex"),
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });

  let logs = "";
  child.stdout?.on("data", (chunk) => { logs = (logs + chunk).slice(-4000); });
  child.stderr?.on("data", (chunk) => { logs = (logs + chunk).slice(-4000); });

  for (let i = 0; i < 120; i += 1) {
    if (child.exitCode !== null) throw new Error(`Next exited early (${child.exitCode}):\n${logs}`);
    try {
      const res = await fetch(`http://127.0.0.1:${port}/staff/login`);
      if (res.ok) return child;
    } catch { /* waiting for Next server */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  child.kill();
  throw new Error(`Timed out waiting for Next server:\n${logs}`);
}

const { chromium } = loadPlaywright();
const database = await createTestDatabase();
const db = database.client;
const { admins, admin52 } = await seedFixture(db);
const port = await allocatePort();
const BASE = `http://127.0.0.1:${port}`;
const child = await startNextServer(port, database.connectionString);
console.log(`Server ready (dev) on ${BASE}`);

const executablePath = findChromiumExecutable();
const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });

const consoleErrors = [];
const pageErrors = [];
const unexpected5xx = [];
let allow401Logs = false;
let allow503Logs = false;
let apiRequestCount = 0;
let api401Count = 0;

// Active route fault injector — all paused/held requests pause BEFORE route.fetch(), so PGlite (max: 1) never receives concurrent DB calls.
let routeInterceptor = null;

function jsonResponse(status, code, message) {
  return { status, contentType: "application/json", body: JSON.stringify({ error: { code, message } }) };
}

function deferred() {
  let resolve;
  const promise = new Promise((res) => { resolve = res; });
  return { promise, resolve };
}

const context = await browser.newContext({ viewport: { width: 1024, height: 800 } });
let apiQueue = Promise.resolve();

await context.route("**/api/**", (route) => {
  apiRequestCount += 1;
  const url = route.request().url();

  if (routeInterceptor) {
    const handled = routeInterceptor(route, url);
    if (handled) return handled;
  }

  const task = apiQueue.then(async () => {
    try {
      const response = await route.fetch();
      if (response.status() === 401) api401Count += 1;
      await route.fulfill({ response });
    } catch {
      await route.abort().catch(() => {});
    }
  });
  apiQueue = task.catch(() => {});
  return task;
});

function enqueueRealFetch(route) {
  const task = apiQueue.then(async () => {
    try {
      const response = await route.fetch();
      if (response.status() === 401) api401Count += 1;
      await route.fulfill({ response });
    } catch {
      await route.abort().catch(() => {});
    }
  });
  apiQueue = task.catch(() => {});
  return task;
}

const page = await context.newPage();
page.on("console", (msg) => {
  if (msg.type() === "error" && !allow401Logs && !allow503Logs) consoleErrors.push(msg.text());
});
page.on("pageerror", (err) => pageErrors.push(err.message));
page.on("response", (res) => {
  if (res.status() >= 500 && !allow503Logs) unexpected5xx.push(`${res.status()} ${res.url()}`);
});

async function staffLogin(targetPage, email) {
  await targetPage.goto(`${BASE}/staff/login`, { waitUntil: "networkidle" });
  await targetPage.locator('input[name="email"]').fill(email);
  await targetPage.locator("#staff-password").fill(PASSWORD);
  await targetPage.getByRole("button", { name: /Đăng nhập/i }).click();
  await targetPage.waitForURL("**/admin", { timeout: 20000 });
}

async function signOutInSecondTab() {
  const tab2 = await context.newPage();
  await tab2.goto(`${BASE}/admin`, { waitUntil: "networkidle" });
  await tab2.getByRole("button", { name: "Đăng xuất" }).first().click();
  await tab2.waitForURL("**/staff/login*", { timeout: 15000 });
  await tab2.close();
}

async function checkResponsive(prefix, widths = [1024, 768, 320]) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: 800 });
    await page.waitForTimeout(150);
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    assert.ok(overflow.scrollWidth <= overflow.innerWidth, `${prefix} @ ${width}px overflowed: ${overflow.scrollWidth} > ${overflow.innerWidth}`);
    await page.screenshot({ path: path.join(SHOTS, `${prefix}-${width}.png`), fullPage: true });
  }
  await page.setViewportSize({ width: 1024, height: 800 });
}

try {
  // 1. Admin #1 baseline checks: BigInt precision, Today creation vs payment basis, responsive 320/768/1024px, Audit >50 actors & cron drawer, cross-tab logout
  await staffLogin(page, admins[0].email);
  await page.getByText("Bù Gia Mập Đại Ngàn").waitFor({ timeout: 20000 });
  const bodyMonth = await page.locator("body").innerText();
  assert.ok(bodyMonth.includes("9.007.199.254.740.993 ₫"), "Expected exact BigInt total revenue");
  assert.ok(!bodyMonth.includes("9.007.199.254.740.992"), "Must not round past MAX_SAFE_INTEGER");
  assert.ok(bodyMonth.includes("hóa đơn tạo trong kỳ hiện đã thanh toán"));
  assert.ok(bodyMonth.includes("tính theo ngày ghi nhận thanh toán"));
  assert.ok(bodyMonth.includes("1 thanh toán cần rà soát"));
  const revenueTrend = page.getByRole("region", { name: "Biểu đồ xu hướng thu vé theo ngày" });
  const trendTicks = await revenueTrend.locator("[data-money-axis-value]").evaluateAll(ticks =>
    ticks.map(tick => tick.getAttribute("data-money-axis-value")));
  const tickValues = trendTicks.map(BigInt);
  assert.equal(tickValues[0], BigInt(0));
  assert.ok(tickValues.length >= 5);
  const tickStep = tickValues[1] - tickValues[0];
  assert.ok(tickStep > BigInt(0) && tickValues.every((value, index) => value === tickStep * BigInt(index)),
    "The daily revenue chart must use evenly spaced VND gridlines");
  await checkResponsive("admin");

  await page.getByRole("button", { name: "Hôm nay" }).click();
  await page.getByText(/0 hóa đơn tạo trong kỳ hiện đã thanh toán/).waitFor({ timeout: 15000 });
  assert.ok((await page.locator("body").innerText()).includes("500.000 ₫"));

  await page.goto(`${BASE}/admin/audit`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /Xem chi tiết bản ghi/i }).first().waitFor({ timeout: 20000 });
  await page.waitForFunction(() => [...document.querySelectorAll("select option")].some((o) => o.textContent?.includes("Admin phụ 52")), { timeout: 15000 });
  const optionTexts = await page.getByLabel("Chọn tài khoản (mọi vai trò)").locator("option").allInnerTexts();
  assert.ok(optionTexts.some((t) => t.includes("Admin phụ 52")));
  assert.ok(optionTexts.some((t) => t.includes("Cựu nhân viên Hạ Quyền") && t.includes("Khách hàng")));

  await page.getByLabel("Mã người dùng (#ID)").fill(String(admin52.user_id));
  await page.getByRole("search", { name: "Lọc nhật ký hoạt động" })
    .getByRole("button", { name: "Áp dụng bộ lọc", exact: true }).click();
  await page.locator("table").getByText("Admin phụ 52").first().waitFor({ timeout: 10000 });
  await page.getByRole("button", { name: "Xóa bộ lọc" }).click();
  await page.locator("table").getByText("Hệ thống").first().waitFor({ timeout: 10000 });
  await checkResponsive("audit");

  await page.goto(`${BASE}/admin/settings`, { waitUntil: "networkidle" });
  await page.getByText("Thời gian giữ ghế", { exact: true }).waitFor({ timeout: 10000 });
  await checkResponsive("settings");

  // Cross-tab logout on Audit closes drawer
  await page.goto(`${BASE}/admin/audit`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /Xem chi tiết bản ghi/i }).first().click();
  await page.getByRole("dialog").waitFor({ timeout: 5000 });
  await signOutInSecondTab();
  await page.bringToFront();
  await page.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.getByText("Phiên đăng nhập đã kết thúc").waitFor({ timeout: 15000 });
  assert.equal(await page.getByRole("dialog").count(), 0);
  assert.equal(await page.locator("table").count(), 0);
  console.log("PASS: baseline UI + BigInt + >50 actors + cross-tab logout + 320/768/1024px");

  // 2. R3-A: Audit summary 503 BEFORE real DB 401 while AuditDetail drawer is open
  allow401Logs = true;
  allow503Logs = true;
  await staffLogin(page, admins[1].email);
  await page.goto(`${BASE}/admin/audit`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /Xem chi tiết bản ghi/i }).first().waitFor({ timeout: 20000 });

  // Fail `total` summary with 503 immediately while holding `RoleChanged` in flight, then open drawer, then lock Admin and release real 401
  const roleGate = deferred();
  const capturedRoleRoutes = [];
  routeInterceptor = (route, url) => {
    const parsed = new URL(url);
    if (parsed.pathname !== "/api/admin/audit" || parsed.searchParams.get("pageSize") !== "1") return null;
    if (!parsed.searchParams.get("action")) {
      return route.fulfill(jsonResponse(503, "UNAVAILABLE", "Total summary 503"));
    }
    if (parsed.searchParams.get("action") === "RoleChanged") {
      capturedRoleRoutes.push(route);
      return roleGate.promise.then(() => enqueueRealFetch(route));
    }
    return null;
  };

  await page.getByRole("button", { name: "Làm mới" }).click();
  await page.getByText("Không tải được thống kê nhật ký 7 ngày").waitFor({ timeout: 10000 });
  await page.getByRole("button", { name: /Xem chi tiết bản ghi/i }).first().waitFor({ timeout: 10000 });
  assert.equal(capturedRoleRoutes.length, 1, "RoleChanged request must be held in flight after total settled 503");

  await page.getByRole("button", { name: /Xem chi tiết bản ghi/i }).first().click();
  await page.getByRole("dialog").waitFor({ timeout: 5000 });

  await db.user.update({
    where: { user_id: admins[1].user_id },
    data: { status: "Locked", auth_version: { increment: 1 } },
  });
  apiRequestCount = 0;
  api401Count = 0;
  roleGate.resolve();

  await page.getByText("Phiên đăng nhập đã kết thúc").waitFor({ timeout: 10000 });
  assert.ok(api401Count >= 1, "Expected real DB 401 from held RoleChanged request");
  assert.equal(await page.getByRole("dialog").count(), 0, "AuditDetail drawer MUST close after late 401 following 503");
  assert.equal(await page.locator("table").count(), 0, "Audit rows MUST clear after late 401 following 503");
  assert.equal(await page.locator(".animate-pulse").count(), 0);
  const reqsAfterR3A = apiRequestCount;
  await page.waitForTimeout(3000);
  assert.equal(apiRequestCount, reqsAfterR3A, `R3-A must not loop requests (${apiRequestCount} vs ${reqsAfterR3A})`);
  await page.screenshot({ path: path.join(SHOTS, "r3a-audit-503-before-401-closed.png"), fullPage: true });
  routeInterceptor = null;
  console.log("PASS: R3-A audit 503-before-401 closes open drawer & stops requests");

  // 3. R3-B: Reversed order — real DB 401 FIRST while sibling summary request hangs & another returns 503, with drawer open
  await context.clearCookies();
  await staffLogin(page, admins[2].email);
  await page.goto(`${BASE}/admin/audit`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /Xem chi tiết bản ghi/i }).first().waitFor({ timeout: 20000 });

  const pendingTotal = deferred();
  const roleBGate = deferred();
  const slow503Gate = deferred();
  const capturedB = { total: 0, role: 0 };
  routeInterceptor = (route, url) => {
    const parsed = new URL(url);
    if (parsed.pathname !== "/api/admin/audit" || parsed.searchParams.get("pageSize") !== "1") return null;
    const action = parsed.searchParams.get("action");
    if (!action) {
      capturedB.total += 1;
      return pendingTotal.promise.then(() => route.abort().catch(() => {}));
    }
    if (action === "RoleChanged") {
      capturedB.role += 1;
      return roleBGate.promise.then(() => enqueueRealFetch(route));
    }
    if (action === "AccountStatusChanged") {
      return slow503Gate.promise.then(() => route.fulfill(jsonResponse(503, "UNAVAILABLE", "Slow 503")).catch(() => {}));
    }
    return null;
  };

  await page.getByRole("button", { name: "Làm mới" }).click();
  await page.getByRole("button", { name: /Xem chi tiết bản ghi/i }).first().waitFor({ timeout: 10000 });
  await new Promise((r) => setTimeout(r, 100));
  assert.ok(capturedB.total >= 1 && capturedB.role >= 1, "Summary requests must be in flight");

  await page.getByRole("button", { name: /Xem chi tiết bản ghi/i }).first().click();
  await page.getByRole("dialog").waitFor({ timeout: 5000 });

  await db.user.update({
    where: { user_id: admins[2].user_id },
    data: { status: "Locked", auth_version: { increment: 1 } },
  });
  apiRequestCount = 0;
  api401Count = 0;
  roleBGate.resolve();
  setTimeout(() => slow503Gate.resolve(), 80);

  await page.getByText("Phiên đăng nhập đã kết thúc").waitFor({ timeout: 10000 });
  assert.ok(api401Count >= 1);
  assert.equal(await page.getByRole("dialog").count(), 0, "R3-B drawer MUST close when 401 precedes pending/503 siblings");
  assert.equal(await page.locator("table").count(), 0);
  pendingTotal.resolve();
  const reqsAfterR3B = apiRequestCount;
  await page.waitForTimeout(3000);
  assert.equal(apiRequestCount, reqsAfterR3B, "R3-B must not loop requests");
  routeInterceptor = null;
  console.log("PASS: R3-B audit 401-before-pending/503 closes drawer immediately");

  // 4. R3-C: Dashboard 503 BEFORE real DB 401 — (1) main revenue sibling & (2) auxiliary /api/staff/trips
  await context.clearCookies();
  await staffLogin(page, admins[3].email);
  await page.getByText("Bù Gia Mập Đại Ngàn").waitFor({ timeout: 15000 });

  const tripRevGate = deferred();
  const capturedTripRev = [];
  routeInterceptor = (route, url) => {
    const parsed = new URL(url);
    if (parsed.pathname !== "/api/admin/reports/revenue") return null;
    if (parsed.searchParams.get("group_by") === "day") {
      return route.fulfill(jsonResponse(503, "UNAVAILABLE", "Daily revenue 503"));
    }
    if (parsed.searchParams.get("group_by") === "trip") {
      capturedTripRev.push(route);
      return tripRevGate.promise.then(() => enqueueRealFetch(route));
    }
    return null;
  };
  await page.getByRole("button", { name: "Làm mới" }).click();
  await page.getByText("Máy chủ báo cáo chưa phản hồi. Vui lòng thử lại.").waitFor({ timeout: 10000 });
  assert.equal(capturedTripRev.length, 1);

  await db.user.update({
    where: { user_id: admins[3].user_id },
    data: { role: "Customer", auth_version: { increment: 1 } },
  });
  apiRequestCount = 0;
  api401Count = 0;
  tripRevGate.resolve();
  await page.getByText("Phiên đăng nhập đã kết thúc").waitFor({ timeout: 10000 });
  assert.ok(api401Count >= 1);
  assert.equal(await page.getByText("Bù Gia Mập Đại Ngàn").count(), 0);
  const reqsAfterR3C1 = apiRequestCount;
  await page.waitForTimeout(3000);
  assert.equal(apiRequestCount, reqsAfterR3C1, "R3-C1 dashboard revenue 503-before-401 must not loop");
  routeInterceptor = null;

  // Auxiliary /api/staff/trips late 401 after revenue 503
  await context.clearCookies();
  await staffLogin(page, admins[4].email);
  await page.getByText("Bù Gia Mập Đại Ngàn").waitFor({ timeout: 15000 });

  const auxTripsGate = deferred();
  const capturedAuxTrips = [];
  routeInterceptor = (route, url) => {
    const parsed = new URL(url);
    if (parsed.pathname === "/api/admin/reports/revenue" && parsed.searchParams.get("group_by") === "day") {
      return route.fulfill(jsonResponse(503, "UNAVAILABLE", "Daily revenue 503"));
    }
    if (parsed.pathname === "/api/staff/trips") {
      capturedAuxTrips.push(route);
      return auxTripsGate.promise.then(() => enqueueRealFetch(route));
    }
    return null;
  };
  await page.getByRole("button", { name: "Hôm nay" }).click();
  await page.getByText("Máy chủ báo cáo chưa phản hồi. Vui lòng thử lại.").waitFor({ timeout: 10000 });
  assert.equal(capturedAuxTrips.length, 1);

  await db.user.update({
    where: { user_id: admins[4].user_id },
    data: { role: "Customer", auth_version: { increment: 1 } },
  });
  apiRequestCount = 0;
  api401Count = 0;
  auxTripsGate.resolve();
  await page.getByText("Phiên đăng nhập đã kết thúc").waitFor({ timeout: 10000 });
  assert.ok(api401Count >= 1);
  const reqsAfterR3C2 = apiRequestCount;
  await page.waitForTimeout(3000);
  assert.equal(apiRequestCount, reqsAfterR3C2, "R3-C2 dashboard trips 503-before-401 must not loop");
  await page.screenshot({ path: path.join(SHOTS, "r3c-dashboard-503-before-401.png"), fullPage: true });
  routeInterceptor = null;
  console.log("PASS: R3-C dashboard 503-before-401 (revenue + auxiliary trips)");

  // 5. R3-D: Pure 503 stays retryable without logging out + R3-E: Stale 401 after switching to Admin #6 does NOT revoke Admin #6
  await context.clearCookies();
  await staffLogin(page, admins[5].email);
  await page.getByText("Bù Gia Mập Đại Ngàn").waitFor({ timeout: 15000 });

  routeInterceptor = (route, url) => (
    url.includes("/api/admin/reports/revenue")
      ? route.fulfill(jsonResponse(503, "UNAVAILABLE", "Temporary 503"))
      : null
  );
  await page.getByRole("button", { name: "Làm mới" }).click();
  await page.getByText("Máy chủ báo cáo chưa phản hồi. Vui lòng thử lại.").waitFor({ timeout: 10000 });
  assert.equal(await page.getByText("Phiên đăng nhập đã kết thúc").count(), 0, "Pure 503 must not log out");
  routeInterceptor = null;
  await page.getByRole("button", { name: "Thử lại" }).first().click();
  await page.getByText("Bù Gia Mập Đại Ngàn").waitFor({ timeout: 15000 });

  // Stale 401 identity-switch check on /admin/audit: hold summary request for Admin #6, switch cookie to Admin #7, release stale 401
  await page.goto(`${BASE}/admin/audit`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /Xem chi tiết bản ghi/i }).first().waitFor({ timeout: 20000 });

  const staleGate = deferred();
  let capturedStale = false;
  routeInterceptor = (route, url) => {
    if (!capturedStale && url.includes("/api/admin/audit") && url.includes("action=TripPriceChanged")) {
      capturedStale = true;
      return staleGate.promise.then(() => route.fulfill(jsonResponse(401, "UNAUTHENTICATED", "Stale identity 401")).catch(() => {}));
    }
    return null;
  };
  await page.getByRole("button", { name: "Làm mới" }).click();
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(capturedStale, true, "Stale TripPriceChanged request must be captured before user switch");

  // Rotate shared context cookie directly to Admin #7 (without signout storage broadcast) so Tab 1 transitions 6:0 -> 7:0 directly on focus
  const csrfRes = await context.request.get(`${BASE}/api/auth/csrf`);
  const { csrfToken } = await csrfRes.json();
  const switchRes = await context.request.post(`${BASE}/api/auth/callback/staff-credentials`, {
    headers: { Origin: BASE },
    form: { csrfToken, email: admins[6].email, password: PASSWORD, callbackUrl: `${BASE}/admin`, json: "true" },
  });
  assert.equal(switchRes.status(), 200, `Expected 200 switching session cookie to ${admins[6].email}`);

  routeInterceptor = null;
  await page.waitForTimeout(1100);
  await page.bringToFront();
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.locator("header, aside").getByText("Admin phụ 07").first().waitFor({ timeout: 15000 });
  staleGate.resolve();
  await page.waitForTimeout(1000);
  await page.getByRole("button", { name: /Xem chi tiết bản ghi/i }).first().waitFor({ timeout: 15000 });
  assert.equal(await page.getByText("Phiên đăng nhập đã kết thúc").count(), 0, "Stale 401 from old Admin #6 must NOT revoke Admin #7");
  assert.ok((await page.locator("table").count()) >= 1, "Admin #7 audit table must remain visible");
  console.log("PASS: R3-D pure 503 retry + R3-E stale 401 across identity switch");

  allow401Logs = false;
  allow503Logs = false;
  assert.deepEqual(consoleErrors, [], `Unexpected console errors: ${consoleErrors.join(" | ")}`);
  assert.deepEqual(pageErrors, [], `Unexpected page errors: ${pageErrors.join(" | ")}`);
  assert.deepEqual(unexpected5xx, [], `Unexpected 5xx responses: ${unexpected5xx.join(" | ")}`);
  console.log("ALL_Q04_BROWSER_REGRESSION_CHECKS_PASSED");
} finally {
  await browser.close();
  if (child.exitCode === null) {
    if (process.platform === "win32" && child.pid) {
      try { execFileSync("taskkill", ["/T", "/F", "/PID", String(child.pid)], { stdio: "ignore" }); } catch { child.kill(); }
    } else {
      child.kill();
    }
  }
  await database.close();
}
