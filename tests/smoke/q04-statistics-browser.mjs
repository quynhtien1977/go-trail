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

const PASSWORD = "StatisticsTest1234!";
const SHOTS = path.join(repoRoot, ".tmp", "statistics-shots");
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

const vnYear = new Intl.DateTimeFormat("en", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric" });
const currentYear = Number(vnYear.format(new Date()));

async function seedFixture(db) {
  const passwordHash = await hash(PASSWORD, 10);
  const admin = await db.user.create({
    data: { email: "admin@stats.test", password_hash: passwordHash, full_name: "Quản trị thống kê", phone: "0901000011", role: "Admin" },
  });
  const routeMgr = await db.user.create({
    data: { email: "routemgr@stats.test", password_hash: passwordHash, full_name: "Quản lý tuyến Stats", phone: "0901000012", role: "RouteMgr" },
  });
  const customer = await db.user.create({
    data: { email: "khach@stats.test", password_hash: passwordHash, full_name: "Khách Thống Kê", phone: "0901000013", role: "Customer" },
  });
  const driver = await db.staff.create({
    data: { full_name: "Tài xế Thống Kê", phone: "0901000014", staff_type: "Driver", license_number: "51B-99999", license_expiry: new Date(`${currentYear + 2}-01-01T00:00:00Z`) },
  });

  // 22 active trips so Q4 covers Top 5 / Top 10 / Top 20 / Xem thêm tiers while keeping Top 10 = 327.805.982 and outside Top 10 = 5.526.000
  const longRouteName = "Hành trình chinh phục đỉnh Bù Gia Mập và thác Đắk Mai liên tuyến 4 ngày 3 đêm";
  const trips = [
    await db.trip.create({ data: { name: "Hiking & Cycling Cát Tiên", city: "Đồng Nai", location_name: "Cát Tiên", length_km: "12.00", base_price: "2500000", description: "Test", schedule_content: "Test" } }),
    await db.trip.create({ data: { name: longRouteName, city: "Bình Phước", location_name: "Bù Gia Mập", length_km: "28.00", base_price: "4200000", description: "Test", schedule_content: "Test" } }),
  ];
  for (let i = 3; i <= 22; i += 1) {
    trips.push(await db.trip.create({
      data: { name: `Tuyến rừng số ${String(i).padStart(2, "0")}`, city: "Lâm Đồng", location_name: "Đà Lạt", length_km: "15.00", base_price: "1500000", description: "Test", schedule_content: "Test" },
    }));
  }

  // Create vehicle + 8 seats (used cleanly by check-in & hold fixtures without active-seat collision)
  const vehicle = await db.vehicle.create({
    data: {
      plate_number: "51B-777.01",
      vehicle_type: "29 chỗ",
      seat_count: 8,
      seats: {
        create: Array.from({ length: 8 }, (_, idx) => ({
          seat_name: `A${idx + 1}`,
          floor_level: 1,
          x_position: idx,
          y_position: 1,
        })),
      },
    },
    include: { seats: true },
  });
  const pickup0 = await db.pickupPoint.create({
    data: { trip_id: trips[0].trip_id, name: "Ngã tư Hàng Xanh", address: "Bình Thạnh, TP.HCM" },
  });

  const depDates = {
    draft: new Date(`${currentYear}-11-12T05:00:00+07:00`),
    open: new Date(`${currentYear}-11-15T05:00:00+07:00`),
    running: new Date(`${currentYear}-11-20T05:00:00+07:00`),
    priorYear: new Date(`${currentYear - 1}-06-10T05:00:00+07:00`),
  };

  await db.departure.create({
    data: { trip_id: trips[0].trip_id, status: "Draft", min_passengers: 2, invoice_owner_user_id: routeMgr.user_id, departure_date: depDates.draft, booking_deadline: new Date(`${currentYear}-11-10T05:00:00+07:00`) },
  });
  const depOpen = await db.departure.create({
    data: { trip_id: trips[0].trip_id, status: "Open", min_passengers: 2, invoice_owner_user_id: routeMgr.user_id, departure_date: depDates.open, booking_deadline: new Date(`${currentYear}-11-14T05:00:00+07:00`) },
  });
  const depRunning = await db.departure.create({
    data: { trip_id: trips[0].trip_id, status: "Running", min_passengers: 2, invoice_owner_user_id: routeMgr.user_id, departure_date: depDates.running, booking_deadline: new Date(`${currentYear}-11-18T05:00:00+07:00`) },
  });
  await db.departureCost.create({
    data: { departure_id: depRunning.departure_id, staff_id: driver.staff_id, cost_type: "Staff", amount: "12000000", description: "Công lái xe" },
  });
  await db.vehicleMaintenance.create({
    data: { vehicle_id: vehicle.vehicle_id, start_date: new Date(`${currentYear}-10-05T00:00:00Z`), end_date: new Date(`${currentYear}-10-06T00:00:00Z`), description: "Bảo dưỡng định kỳ", cost: "4500000" },
  });

  const openPickup = await db.departurePickup.create({
    data: { departure_id: depOpen.departure_id, pickup_id: pickup0.pickup_id, pickup_time: new Date(`${currentYear}-11-15T04:00:00+07:00`) },
  });
  const openDepVeh = await db.departureVehicle.create({
    data: { departure_id: depOpen.departure_id, vehicle_id: vehicle.vehicle_id },
  });
  const openSeats = [];
  for (const seat of vehicle.seats.slice(0, 6)) {
    openSeats.push(await db.departureSeat.create({
      data: { dep_vehicle_id: openDepVeh.dep_vehicle_id, seat_id: seat.seat_id },
    }));
  }

  const q4TripDeps = [depOpen];
  for (let i = 1; i < trips.length; i += 1) {
    q4TripDeps.push(await db.departure.create({
      data: {
        trip_id: trips[i].trip_id, status: "Confirmed", min_passengers: 1, invoice_owner_user_id: routeMgr.user_id,
        departure_date: new Date(`${currentYear}-11-22T05:00:00+07:00`), booking_deadline: new Date(`${currentYear}-11-20T05:00:00+07:00`),
      },
    }));
  }
  const depPrevYear = await db.departure.create({
    data: { trip_id: trips[0].trip_id, status: "Ended", min_passengers: 1, invoice_owner_user_id: routeMgr.user_id, departure_date: depDates.priorYear, booking_deadline: new Date(`${currentYear - 1}-06-08T05:00:00+07:00`) },
  });

  // Seed Q4 fares across all 22 trips (Q1 intentionally 0đ, Q2 has 15.000.000đ, Q3 has 0đ)
  // Cát Tiên (#0): 75.542.000, longRoute (#1): 60.000.000
  // #0..#4 (Top 5) = 240.542.000 (other_amount = 92.789.982)
  // #0..#9 (Top 10) = 327.805.982 (other_amount = 5.526.000)
  // #0..#19 (Top 20) = 333.105.982 (other_amount = 226.000)
  // #20..#21 = 126.000 + 100.000 => Q4 total across all 22 trips = 333.331.982
  const q4Amounts = [
    "75542000", "60000000", "40000000", "35000000", "30000000",
    "25000000", "22000000", "18000000", "12263982", "10000000",
    "800000", "700000", "650000", "600000", "550000",
    "500000", "450000", "400000", "350000", "300000",
    "126000", "100000",
  ];
  let invSeq = 1;
  for (let i = 0; i < q4Amounts.length; i += 1) {
    const invCreatedAt = new Date(`${currentYear}-10-${String(i + 1).padStart(2, "0")}T04:00:00Z`);
    const payAt = new Date(`${currentYear}-10-${String(i + 2).padStart(2, "0")}T05:00:00Z`);
    // Overpay by +100.000đ on #0 so received amount differs visibly from ticket revenue
    const receivedAmt = i === 0 ? String(BigInt(q4Amounts[i]) + BigInt(100000)) : q4Amounts[i];
    const inv = await db.invoice.create({
      data: {
        customer_id: customer.user_id, departure_id: q4TripDeps[i].departure_id, payment_code: `Q4INV${invSeq}`,
        total_amount: q4Amounts[i], status: "Paid", expires_at: invCreatedAt, created_at: invCreatedAt,
        responsible_user_id: routeMgr.user_id, responsible_name_snapshot: routeMgr.full_name, responsible_role_snapshot: routeMgr.role,
      },
    });
    await db.payment.create({
      data: {
        invoice_id: inv.invoice_id, amount: receivedAmt, transaction_id: `TX-Q4-${invSeq}`,
        reference_code: `Q4INV${invSeq}`, status: "Success", raw_payload: "{}", created_at: payAt,
      },
    });
    if (i === 0) {
      await db.departureSeat.updateMany({
        where: { dep_seat_id: { in: openSeats.slice(0, 3).map((s) => s.dep_seat_id) } },
        data: { status: "Sold", invoice_id: inv.invoice_id },
      });
      // Seed CheckedIn, Pending, and Absent tickets on Paid invoice in Q4
      await db.invoiceDetail.createMany({
        data: [
          {
            invoice_id: inv.invoice_id, dep_seat_id: openSeats[0].dep_seat_id, dep_pickup_id: openPickup.dep_pickup_id,
            passenger_name: "Khách đã lên xe", passenger_phone: "0902000001", emergency_contact: "0902000099", health_declaration: true,
            unit_price: "25000000", ticket_code: "TKT-CHK-01", status: "Valid", check_in_status: "CheckedIn",
          },
          {
            invoice_id: inv.invoice_id, dep_seat_id: openSeats[1].dep_seat_id, dep_pickup_id: openPickup.dep_pickup_id,
            passenger_name: "Khách chưa lên xe", passenger_phone: "0902000002", emergency_contact: "0902000099", health_declaration: true,
            unit_price: "25000000", ticket_code: "TKT-PND-02", status: "Valid", check_in_status: "Pending",
          },
          {
            invoice_id: inv.invoice_id, dep_seat_id: openSeats[2].dep_seat_id, dep_pickup_id: openPickup.dep_pickup_id,
            passenger_name: "Khách vắng mặt", passenger_phone: "0902000003", emergency_contact: "0902000099", health_declaration: true,
            unit_price: "25542000", ticket_code: "TKT-ABS-03", status: "Valid", check_in_status: "Absent",
          },
        ],
      });
    }
    invSeq += 1;
  }

  // Q2 revenue + prior year revenue
  const q2At = new Date(`${currentYear}-05-10T04:00:00Z`);
  const q2Inv = await db.invoice.create({
    data: { customer_id: customer.user_id, departure_id: depOpen.departure_id, payment_code: "Q2INV", total_amount: "15000000", status: "Paid", expires_at: q2At, created_at: q2At },
  });
  await db.payment.create({
    data: { invoice_id: q2Inv.invoice_id, amount: "15000000", transaction_id: "TX-Q2", reference_code: "Q2INV", status: "Success", raw_payload: "{}", created_at: q2At },
  });
  const pyAt = new Date(`${currentYear - 1}-06-10T04:00:00Z`);
  const pyInv = await db.invoice.create({
    data: { customer_id: customer.user_id, departure_id: depPrevYear.departure_id, payment_code: "PYINV", total_amount: "42000000", status: "Paid", expires_at: pyAt, created_at: pyAt },
  });
  await db.payment.create({
    data: { invoice_id: pyInv.invoice_id, amount: "42000000", transaction_id: "TX-PY", reference_code: "PYINV", status: "Success", raw_payload: "{}", created_at: pyAt },
  });

  // Live Pending hold vs Overdue Pending hold (classified into Expired in activity!) + NeedsReview payments
  const q4HoldAt = new Date(`${currentYear}-11-05T04:00:00Z`);
  const livePendingInv = await db.invoice.create({
    data: {
      customer_id: customer.user_id, departure_id: depOpen.departure_id, payment_code: "LIVEHOLD",
      total_amount: "2500000", status: "Pending", expires_at: new Date(Date.now() + 86_400_000), created_at: q4HoldAt,
    },
  });
  await db.invoiceDetail.create({
    data: {
      invoice_id: livePendingInv.invoice_id, dep_seat_id: openSeats[3].dep_seat_id, dep_pickup_id: openPickup.dep_pickup_id,
      passenger_name: "Khách giữ chỗ", passenger_phone: "0902000004", emergency_contact: "0902000099", health_declaration: true,
      unit_price: "2500000", status: "Pending",
    },
  });

  const expiredPendingInv = await db.invoice.create({
    data: {
      customer_id: customer.user_id, departure_id: depOpen.departure_id, payment_code: "EXPIREDHOLD",
      total_amount: "2500000", status: "Pending", expires_at: new Date(Date.now() - 86_400_000), created_at: q4HoldAt,
    },
  });
  await db.invoiceDetail.create({
    data: {
      invoice_id: expiredPendingInv.invoice_id, dep_seat_id: openSeats[4].dep_seat_id, dep_pickup_id: openPickup.dep_pickup_id,
      passenger_name: "Khách quá hạn", passenger_phone: "0902000005", emergency_contact: "0902000099", health_declaration: true,
      unit_price: "2500000", status: "Pending",
    },
  });

  for (let i = 1; i <= 3; i += 1) {
    await db.payment.create({
      data: {
        invoice_id: null, amount: "1000000", transaction_id: `TX-NR-${i}`,
        reference_code: `UNKNOWN${i}`, status: "NeedsReview", raw_payload: "{}", created_at: new Date(`${currentYear}-10-15T06:00:00Z`),
      },
    });
  }

  // Stock receipts across Draft, Pending, Returned, Posted in current Q4
  const supplier = await db.supplier.create({ data: { name: "NCC Thiết bị Rừng" } });
  const item = await db.supplyItem.create({ data: { name: "Lều cắm trại", category: "Gear", unit: "chiếc" } });
  const receiptBaseAt = new Date(`${currentYear}-10-20T04:00:00Z`);
  for (const [idx, status] of ["Draft", "Pending", "Pending", "Returned", "Posted"].entries()) {
    const rec = await db.stockReceipt.create({
      data: {
        supplier_id: supplier.supplier_id, supplier_name: supplier.name, status, invoice_total: status === "Posted" ? "3500000" : "1000000",
        adjustment: "0", author_id: admin.user_id, created_at: receiptBaseAt,
        reviewer_id: status === "Returned" || status === "Posted" ? routeMgr.user_id : null,
        review_note: status === "Returned" ? "Thiếu số hóa đơn" : null,
        posted_at: status === "Posted" ? receiptBaseAt : null, idempotency_key: `rec-stat-${idx}-${status}`,
      },
    });
    const line = await db.stockReceiptLine.create({
      data: {
        receipt_id: rec.receipt_id, item_id: item.item_id, item_name: item.name, unit: item.unit,
        quantity: 1, unit_cost: status === "Posted" ? "3500000" : "1000000",
      },
    });
    if (status === "Posted") {
      await db.supplyTransaction.create({
        data: {
          item_id: item.item_id, created_by_user_id: admin.user_id, txn_type: "Receive",
          quantity: 1, unit_cost: "3500000", receipt_line_id: line.line_id,
          idempotency_key: `stats-txn-receive-000${idx}`, created_at: receiptBaseAt,
        },
      });
    }
  }

  return { admin, longRouteName };
}

async function startNextServer(port, connectionString) {
  const child = spawn(process.execPath, [
    "--import", "./tests/helpers/preload-redis.mjs",
    "node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", String(port),
  ], {
    cwd: repoRoot,
    env: {
      ...process.env,
      VERCEL: "",
      NODE_ENV: "production",
      DATABASE_URL: connectionString,
      DIRECT_URL: connectionString,
      AUTH_SECRET: randomBytes(32).toString("hex"),
      NEXTAUTH_URL: `https://localhost:${port}`,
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
    } catch { /* wait */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  child.kill();
  throw new Error(`Timed out waiting for Next:\n${logs}`);
}

async function signInAsStaff(baseUrl, origin, email) {
  const jar = new Map();
  const collectCookies = (res) => {
    for (const raw of res.headers.getSetCookie()) {
      const pair = raw.split(";")[0];
      const eq = pair.indexOf("=");
      if (eq > 0) jar.set(pair.slice(0, eq), pair.slice(eq + 1));
    }
  };
  const cookieHeader = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
  const csrfRes = await fetch(`${baseUrl}/api/auth/csrf`);
  collectCookies(csrfRes);
  const { csrfToken } = await csrfRes.json();
  const loginRes = await fetch(`${baseUrl}/api/auth/callback/staff-credentials`, {
    method: "POST",
    headers: {
      origin,
      cookie: cookieHeader(),
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ email, password: PASSWORD, csrfToken, json: "true", callbackUrl: "/admin/statistics" }),
    redirect: "manual",
  });
  collectCookies(loginRes);
  assert.equal(loginRes.status, 200, `Login must succeed for ${email}`);
  assert.ok([...jar.keys()].some((key) => key.includes("session-token")), "Session token cookie must be issued");
  return cookieHeader();
}

const { chromium } = loadPlaywright();
const database = await createTestDatabase();
const { admin, longRouteName } = await seedFixture(database.client);
const port = await allocatePort();
const BASE = `http://127.0.0.1:${port}`;
const ORIGIN = `https://localhost:${port}`;
const child = await startNextServer(port, database.connectionString);
const sessionCookie = await signInAsStaff(BASE, ORIGIN, admin.email);
const executablePath = findChromiumExecutable();
const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });

const consoleErrors = [];
const pageErrors = [];
const unexpected5xx = [];
let mock503 = false;
let allowErrors = false;

const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
let apiQueue = Promise.resolve();
await context.route(`${BASE}/**`, (route) => {
  const req = route.request();
  const url = req.url();
  if (mock503 && url.includes("/api/admin/reports/finance")) {
    return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: { code: "UNAVAILABLE", message: "Service unavailable" } }) });
  }
  const headers = { ...req.headers(), cookie: sessionCookie };
  const needsDbLock = url.includes("/api/") || req.resourceType() === "document";
  const forward = async () => {
    try {
      const response = await route.fetch({ headers });
      await route.fulfill({ response });
    } catch {
      await route.abort().catch(() => {});
    }
  };
  if (!needsDbLock) return forward();
  const task = apiQueue.then(forward);
  apiQueue = task.catch(() => {});
  return task;
});

const page = await context.newPage();
page.on("console", (msg) => {
  if (msg.type() === "error" && !allowErrors) consoleErrors.push(msg.text());
});
page.on("pageerror", (err) => pageErrors.push(err.message));
page.on("response", (res) => {
  if (res.status() >= 500 && !allowErrors) unexpected5xx.push(`${res.status()} ${res.url()}`);
});

try {
  await page.goto(`${BASE}/staff/supplies`, { waitUntil: "networkidle" });
  const warehouseTabs = page.getByRole("tablist", { name: "Nghiệp vụ vật tư" });
  for (const name of ["Danh mục và tồn kho", "Theo chuyến"]) {
    const tab = warehouseTabs.getByRole("tab", { name });
    await tab.hover();
    const [colors] = await Promise.all([
      tab.evaluate(element => new Promise(resolve => {
        element.addEventListener("click", async () => {
          const colors = [];
          for (let frame = 0; frame < 8; frame++) {
            await new Promise(requestAnimationFrame);
            if (element.getAttribute("aria-selected") === "true") colors.push(getComputedStyle(element).color);
          }
          resolve(colors);
        }, { once: true });
      })),
      tab.click(),
    ]);
    assert.ok(colors.length > 0 && colors.every(color => color === "rgb(255, 255, 255)"),
      `Hovered warehouse tab ${name} must become white as soon as it is selected: ${colors.join(", ")}`);
    await page.waitForFunction(label => {
      const tab = Array.from(document.querySelectorAll('[role="tab"][aria-selected="true"]'))
        .find(element => element.textContent.trim() === label);
      return tab?.matches(':hover') && getComputedStyle(tab).backgroundColor === "rgb(26, 66, 128)";
    }, name);
    assert.equal(await tab.evaluate(element => getComputedStyle(element).color), "rgb(255, 255, 255)",
      `Hovered active warehouse tab ${name} must be white on navy`);
    if (name === "Danh mục và tồn kho") {
      await warehouseTabs.screenshot({ path: path.join(SHOTS, "warehouse-active-tab-hover.png") });
    }
  }

  await page.goto(`${BASE}/admin/statistics`, { waitUntil: "networkidle" });
  await page.getByText("Thu vé và chi ghi nhận").waitFor({ timeout: 20000 });
  const annualTable = page.getByRole("region", { name: "Bảng thu chi theo năm" });
  const annualChart = page.getByRole("region", { name: "Biểu đồ thu chi theo năm", exact: true });
  assert.equal(await annualChart.locator('[data-money-axis-value="0"]').count(), 1);
  assert.ok(await annualChart.locator("[data-money-axis-value]").count() >= 5,
    "The income and expense comparison also uses the rounded money scale");
  async function assertEqualComparisonColumns(table, chart, label) {
    const [tableBox, chartBox] = await Promise.all([table.boundingBox(), chart.boundingBox()]);
    assert.ok(tableBox && chartBox && tableBox.x < chartBox.x, `${label}: keep the table and chart side by side`);
    assert.ok(Math.abs(tableBox.width - chartBox.width) <= 24, `${label}: table and chart should have equal columns`);
  }
  assert.deepEqual(await annualTable.getByRole("columnheader").allTextContents(), ["Chỉ tiêu", "2024", "2025", "2026"]);
  for (const width of [1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await assertEqualComparisonColumns(annualTable, annualChart, `Annual comparison at ${width}px`);
  }
  await page.getByRole("region", { name: "Thu, chi trong 3 năm", exact: true })
    .screenshot({ path: path.join(SHOTS, "stats-income-expense-year-1440.png") });

  const comparisonPeriod = page.getByLabel("Kỳ thu chi", { exact: true });
  await comparisonPeriod.selectOption("quarter");
  const comparisonYear = page.getByLabel("Năm thu chi", { exact: true });
  const quarterlyComparison = page.getByRole("region", { name: "Bảng thu chi theo quý", exact: true });
  const quarterlyChart = page.getByRole("region", { name: "Biểu đồ thu chi theo quý", exact: true });
  assert.equal(await comparisonYear.inputValue(), "2026");
  assert.deepEqual(await quarterlyComparison.getByRole("columnheader").allTextContents(),
    ["Chỉ tiêu", "Quý 1", "Quý 2", "Quý 3", "Quý 4", "Cả năm"]);
  assert.deepEqual(await quarterlyComparison.getByRole("rowheader").allTextContents(),
    ["Thu vé", "Chi ghi nhận", "Thu − chi"]);
  assert.match(await quarterlyComparison.locator("tbody tr").first().getByRole("cell").nth(1).innerText(), /15\.000\.000/);
  assert.equal(await quarterlyChart.getByRole("button").count(), 4);
  await assertEqualComparisonColumns(quarterlyComparison, quarterlyChart, "Quarterly comparison at 1440px");
  await quarterlyComparison.getByText("Đơn vị VND", { exact: true }).waitFor();
  const yearlyTotals = await quarterlyComparison.locator("tbody tr > td:last-child").allTextContents();
  await quarterlyChart.getByRole("button", { name: /^Quý 4:/ }).focus();
  assert.equal(await quarterlyChart.getByRole("button", { name: /^Quý 4:/ }).getAttribute("aria-pressed"), "true");
  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      `Quarterly comparison must fit the page at ${width}px`);
    const indicator = quarterlyComparison.getByRole("rowheader", { name: "Thu vé", exact: true });
    const labelBefore = await indicator.boundingBox();
    const scrolled = await quarterlyComparison.evaluate(region => { region.scrollLeft = region.scrollWidth; return region.scrollLeft; });
    if (width >= 1024) assert.equal(scrolled, 0, `All quarterly columns must fit at ${width}px`);
    if (scrolled) {
      const labelAfter = await indicator.boundingBox();
      assert.ok(labelBefore && labelAfter && Math.abs(labelAfter.x - labelBefore.x) <= 1,
        `Indicator column must stay visible when scrolling the quarters at ${width}px`);
    }
    await quarterlyComparison.evaluate(region => { region.scrollLeft = 0; });
    await page.getByRole("region", { name: "Thu, chi năm 2026", exact: true })
      .screenshot({ path: path.join(SHOTS, `stats-income-expense-quarter-${width}.png`) });
  }

  await comparisonPeriod.selectOption("month");
  const monthlyComparison = page.getByRole("region", { name: "Bảng thu chi theo tháng", exact: true });
  await assertEqualComparisonColumns(monthlyComparison,
    page.getByRole("region", { name: "Biểu đồ thu chi theo tháng", exact: true }), "Monthly comparison at 1440px");
  assert.equal(await monthlyComparison.locator("tbody tr").count(), 12);
  const monthlyTotals = await monthlyComparison.locator("tfoot td").allInnerTexts();
  assert.deepEqual(monthlyTotals.map(value => value.replace(/\s*₫$/, "")), yearlyTotals);
  await comparisonYear.selectOption("2025");
  await page.getByRole("heading", { name: "Thu, chi năm 2025", exact: true }).waitFor();
  await page.setViewportSize({ width: 320, height: 900 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Monthly comparison must fit the mobile page");
  assert.ok(await monthlyComparison.evaluate(table => table.scrollWidth <= table.clientWidth), "All monthly amounts must fit without scrolling the table");
  await page.getByRole("region", { name: "Thu, chi năm 2025", exact: true }).screenshot({ path: path.join(SHOTS, "stats-income-expense-month-320.png") });
  await comparisonPeriod.selectOption("year");
  await page.setViewportSize({ width: 1440, height: 900 });

  // 1. The review opens with ranked bars for all quarters to the right of the table.
  const fareSection = page.locator('[aria-labelledby="fare-heading"]');
  const overview = fareSection.getByRole("region", { name: "Biểu đồ Top 5 theo kỳ" });
  const overviewTable = fareSection.getByRole("region", { name: "Bảng tiền vé theo kỳ" });
  const periodGroups = overview.locator("[data-period-slot]");
  const waitFareSettled = () => page.waitForFunction(() =>
    document.querySelector('[aria-labelledby="fare-heading"]')?.getAttribute("aria-busy") === "false");
  await overview.waitFor({ timeout: 10000 });
  const axisLabels = overview.locator("[data-money-axis-value]:visible");
  assert.deepEqual(await axisLabels.allTextContents(), ["0 ₫", "20 tr", "40 tr", "60 tr", "80 tr"]);
  assert.deepEqual(await periodGroups.evaluateAll(groups => groups.map(group => group.getAttribute("data-period-slot"))),
    ["Quý 1", "Quý 2", "Quý 3", "Quý 4"], "All quarters should be rendered without interaction");
  assert.equal(await overview.getByRole("button").count(), 0, "There must be no period or total-bar buttons");
  const initialTableRect = await overviewTable.boundingBox();
  const fullMainRect = await overview.boundingBox();
  assert.ok(fullMainRect?.height >= 340, "The desktop chart should use the height next to the table");
  assert.ok(initialTableRect && fullMainRect && initialTableRect.x < fullMainRect.x,
    "The desktop ranking chart must remain to the right of the table");

  async function assertReadableAmountOnHover(bar) {
    await bar.hover();
    const value = bar.locator("[data-chart-amount]");
    await value.waitFor();
    assert.equal(await bar.getAttribute("title"), null, "A native tooltip must not cover the amount");
    const ratio = await value.evaluate(element => {
      const style = getComputedStyle(element);
      const colors = [style.color, style.backgroundColor].map(color => color.match(/[\d.]+/g).map(Number));
      const luminance = (rgb) => rgb.slice(0, 3).reduce((sum, component, index) => {
        const v = component / 255;
        return sum + (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][index];
      }, 0);
      if (colors[1][3] === 0) throw new Error("Expected a solid background for the hovered value");
      const brightness = colors.map(luminance);
      return (Math.max(...brightness) + 0.05) / (Math.min(...brightness) + 0.05);
    });
    assert.ok(ratio >= 4.5, `Hovered amount must stay readable, got contrast ${ratio.toFixed(2)}:1`);
  }

  const rankingPlot = overview.getByRole("group", { name: "Quý 4", exact: true });
  const quarter2 = overview.getByRole("group", { name: "Quý 2", exact: true });
  const rankBars = rankingPlot.getByRole("img");
  const fills = rankingPlot.locator("[data-chart-bar]");
  assert.equal(await rankBars.count(), 5, "Top five of Q4 are present from the first render");
  assert.equal(await quarter2.getByRole("img").count(), 1, "Q2 renders its only ranked route at the same time");
  for (const label of ["Quý 1", "Quý 3"]) {
    const emptyQuarter = overview.getByRole("group", { name: label, exact: true });
    assert.equal(await emptyQuarter.getByRole("img").count(), 0);
    await emptyQuarter.getByText("0 ₫", { exact: true }).waitFor();
  }
  const widthAndMotion = await fills.evaluateAll(bars =>
    bars.map(bar => ({ width: bar.getBoundingClientRect().width, animation: getComputedStyle(bar).animationName })));
  assert.ok(widthAndMotion.every(bar => bar.width > 0 && bar.width <= 20 && bar.animation === "none"),
    "Ranking bars stay slim and appear without animation");
  const gaps = await fills.evaluateAll(bars => bars.slice(1).map((bar, index) =>
    bar.getBoundingClientRect().left - bars[index].getBoundingClientRect().right));
  assert.ok(gaps.every(gap => gap >= 0 && gap <= 2), `Related bars have at most a 2px gutter (${gaps})`);
  const largest = await fills.first().boundingBox();
  const q2Height = (await quarter2.locator("[data-chart-bar]").boundingBox())?.height;
  assert.ok(largest && q2Height && Math.abs(q2Height - largest.height * (15_000_000 / 75_542_000)) <= 1,
    "Bar heights in different quarters must share one scale");
  const colors = await fills.evaluateAll(bars => bars.map(bar => getComputedStyle(bar).backgroundColor));
  const legend = fareSection.getByRole("list", { name: "Chú giải tuyến Quý 4" });
  const legendColors = await legend.locator("[data-chart-key]").evaluateAll(keys => keys.map(key => getComputedStyle(key).backgroundColor));
  assert.equal(new Set(colors).size, 5);
  assert.deepEqual(legendColors, colors, "Each period's legend must match its bar colors");
  const rankedNames = await rankBars.evaluateAll(bars => bars.map(bar =>
    bar.getAttribute("aria-label").replace(/: [\d.]+ ₫$/, "")));
  assert.deepEqual(await legend.getByRole("listitem").allInnerTexts(), rankedNames);
  await legend.getByText(longRouteName, { exact: true }).waitFor();
  const catTien = rankingPlot.getByRole("img", { name: "Cát Tiên: 75.542.000 ₫" });
  await assertReadableAmountOnHover(catTien);
  assert.equal(await catTien.locator("[data-chart-amount]").innerText(), "75.542.000 ₫");
  await fareSection.screenshot({ path: path.join(SHOTS, "fare-ranked-periods-1440.png") });
  await page.screenshot({ path: path.join(SHOTS, "stats-quarter-1440.png"), fullPage: true });

  // The Top filter and progressive expansion control the table while the chart shows up to five items.
  const showMore = page.getByRole("button", { name: /^Xem thêm/ });
  assert.equal(await showMore.count(), 1);
  const topSelect = page.getByLabel("Hiển thị", { exact: true });
  await topSelect.selectOption("5");
  await page.getByText("Đang hiển thị 5 tuyến dẫn đầu theo bộ lọc Top 5.").waitFor({ timeout: 5000 });
  await showMore.click();
  await page.getByText("Đang hiển thị 10 tuyến dẫn đầu theo bộ lọc Top 10.").waitFor({ timeout: 5000 });
  assert.equal(await topSelect.inputValue(), "10");
  await showMore.click();
  await page.getByText("Đang hiển thị 20 tuyến dẫn đầu theo bộ lọc Top 20.").waitFor({ timeout: 5000 });
  assert.equal(await topSelect.inputValue(), "20");
  assert.equal(await rankBars.count(), 5);
  assert.equal(await periodGroups.count(), 4);
  await topSelect.selectOption("10");
  await waitFareSettled();

  // All four groups fit the chart, which stacks below the table on narrow screens.
  for (const width of [1440, 1280, 1024, 768, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(150);
    const metrics = await overview.evaluate(plot => ({
      scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth,
      periodScrollWidth: plot.scrollWidth, periodClientWidth: plot.clientWidth,
    }));
    assert.ok(metrics.scrollWidth <= metrics.innerWidth, `Overflow @ ${width}px: ${metrics.scrollWidth} > ${metrics.innerWidth}`);
    assert.ok(
      metrics.periodScrollWidth <= metrics.periodClientWidth,
      `All quarter groups must fit @ ${width}px (${metrics.periodScrollWidth} > ${metrics.periodClientWidth})`,
    );
    if (width < 1024) {
      const lBox = await overviewTable.boundingBox();
      const rBox = await overview.boundingBox();
      assert.ok(lBox && rBox && lBox.y < rBox.y, `Narrow viewport @ ${width}px must stack into 1 column`);
    }
    if (width === 320) {
      const yearHeadings = page.getByRole("region", { name: "Thu, chi trong 3 năm" })
        .getByRole("heading", { name: /^20\d{2}$/ });
      assert.deepEqual(await yearHeadings.allTextContents(), ["2024", "2025", "2026"]);
      await fareSection.screenshot({ path: path.join(SHOTS, "fare-ranked-periods-320.png") });
    }
    await page.screenshot({ path: path.join(SHOTS, `stats-${width}.png`), fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  // 3. Cả năm shows the active Top limit, grouped remainder, and 0/1 item cases.
  await page.getByLabel("Kỳ báo cáo").selectOption("year");
  await waitFareSettled();
  const annualDonut = page.getByRole("region", { name: new RegExp(`Biểu đồ tỷ trọng tiền vé theo tuyến năm ${currentYear}`) });
  await annualDonut.waitFor({ timeout: 10000 });
  const legendItems10 = annualDonut.locator("ul button[aria-pressed]");
  assert.equal(await legendItems10.count(), 11, "Donut must show the current Top 10 and the remainder");
  assert.ok((await legendItems10.allInnerTexts()).every(label => !/[₫%]/.test(label)), "Donut legend shows swatches and names only");
  await annualDonut.getByRole("button", { name: /Các tuyến khác/ }).waitFor();
  await annualDonut.getByText("348.331.982 ₫").first().waitFor({ timeout: 5000 });
  await page.screenshot({ path: path.join(SHOTS, "stats-annual-donut-1440.png"), fullPage: true });

  await showMore.click();
  await waitFareSettled();
  await page.getByText("Đang hiển thị 20 tuyến dẫn đầu theo bộ lọc Top 20.").waitFor({ timeout: 5000 });
  assert.equal(await annualDonut.locator("ul button[aria-pressed]").count(), 21);
  assert.equal(await topSelect.inputValue(), "20");
  await topSelect.selectOption("10");
  await waitFareSettled();

  // Year - 1 has exactly 1 route -> 100%
  await page.getByLabel("Năm", { exact: true }).selectOption(String(currentYear - 1));
  await waitFareSettled();
  const prevDonut = page.getByRole("region", { name: new RegExp(`Biểu đồ tỷ trọng tiền vé theo tuyến năm ${currentYear - 1}`) });
  await prevDonut.waitFor({ timeout: 10000 });
  assert.equal(await prevDonut.locator("ul button[aria-pressed]").count(), 1);
  const prevDonutText = await prevDonut.innerText();
  assert.ok(prevDonutText.includes("Cát Tiên") && prevDonutText.includes("42.000.000 ₫") && prevDonutText.includes("100%"),
    `1-route year must show 100% (${prevDonutText})`);

  // Year - 2 has 0 revenue -> clean empty state
  await page.getByLabel("Năm", { exact: true }).selectOption(String(currentYear - 2));
  await waitFareSettled();
  await page.getByText(new RegExp(`Chưa có doanh thu vé phát sinh trong năm ${currentYear - 2}`)).waitFor({ timeout: 5000 });

  await page.getByLabel("Năm", { exact: true }).selectOption(String(currentYear));
  await waitFareSettled();

  // Switch back to Theo tháng (3 -> 12 visible period groups).
  await page.getByLabel("Kỳ báo cáo").selectOption("month");
  await waitFareSettled();
  await overview.waitFor({ timeout: 10000 });
  assert.equal(await periodGroups.count(), 3);
  await page.getByLabel("Số tháng").selectOption("12");
  await waitFareSettled();
  assert.equal(await periodGroups.count(), 12);
  const october = overview.getByRole("group", { name: "Tháng 10", exact: true });
  assert.equal(await october.getByRole("img").count(), 5);

  await page.getByLabel("Số tháng").selectOption("3");
  await waitFareSettled();
  await page.getByLabel("Từ tháng").selectOption("10");
  await waitFareSettled();
  await overview.waitFor({ timeout: 10000 });
  await page.getByText(new RegExp(`Năm ${currentYear} · Tháng 10 – Tháng 12`)).waitFor({ timeout: 10000 });

  // Verify StaffFeeSummary lives on Statistics ("Theo tháng/năm khởi hành")
  const staffFeeSection = page.locator("#staff-fees");
  await staffFeeSection.getByText("Theo tháng/năm khởi hành").waitFor({ timeout: 10000 });
  const feeText = await staffFeeSection.innerText();
  assert.ok(feeText.includes("Tài xế Thống Kê") && feeText.includes("12.000.000 ₫"), `Expected StaffFeeSummary on /admin/statistics (${feeText})`);

  // Verify 3 activity groups + priority queues + NeedsReview money + expired hold + receipt statuses on Q4 (months=3, start_month=10)
  const actText = await page.locator("body").innerText();
  assert.ok(actText.includes("Bán vé và đối soát"));
  assert.ok(actText.includes("Vận hành chuyến và lên xe"));
  assert.ok(actText.includes("Phiếu nhập kho"));
  assert.ok(actText.includes("Tiền chờ đối soát: 3.000.000 ₫"), "Expected NeedsReview amount in Bán vé và đối soát");
  assert.ok(actText.includes("3 giao dịch · 3.000.000 ₫"), "Expected priority NeedsReview banner");
  assert.ok(actText.includes("2 chờ duyệt · 1 đã trả lại"), "Expected pending/returned stock receipts priority strip");
  const expiredLine = await page.locator("li").filter({ hasText: "Hết hạn giữ ghế" }).innerText();
  assert.ok(expiredLine.includes("1 hóa đơn"), `Overdue Pending hold must be counted in Expired (got: ${expiredLine})`);
  assert.ok(actText.includes("Chưa lên xe") && actText.includes("Đã lên xe") && actText.includes("Vắng mặt"));
  assert.ok(actText.includes("Đã đóng bán") && actText.includes("Đã xác nhận chạy"), "Departure activity must use unified Ops labels");
  assert.ok(!actText.includes("Đã hủy · Dữ liệu cũ") && !actText.includes("Đã dời lịch · Dữ liệu cũ"), "Zero-count legacy departures must stay hidden in report");
  assert.ok(!actText.includes("Đã hủy giữ ghế"), "Legacy invoice filter wording must be absent");
  assert.ok(actText.includes("Tiền đã nhận: 333.431.982 ₫"), "Received amount must reflect overpayment separately from ticket revenue");

  // Every grouping refreshes the already visible rankings.
  const selections = [
    { group: "departure", unit: "chuyến", entity: /#\d+ · Cát Tiên/, amount: "75.542.000 ₫" },
    { group: "staff", unit: "nhân viên", entity: /Quản lý tuyến Stats/, amount: "333.331.982 ₫" },
    { group: "customer", unit: "khách hàng", entity: /Khách Thống Kê/, amount: "333.331.982 ₫" },
  ];
  for (const { group, unit, entity, amount } of selections) {
    await page.getByLabel("Xem theo").selectOption(group);
    const column = october.getByRole("img", { name: entity }).first();
    await column.waitFor({ timeout: 10000 });
    assert.ok((await column.getAttribute("aria-label")).includes(amount));
    assert.equal(await periodGroups.count(), 3);
    await fareSection.getByRole("list", { name: `Chú giải ${unit} Tháng 10` }).waitFor();
  }
  await page.getByLabel("Kỳ báo cáo").selectOption("year");
  for (const { group, unit, entity } of selections) {
    await page.getByLabel("Xem theo").selectOption(group);
    const donut = page.getByRole("region", { name: `Biểu đồ tỷ trọng tiền vé theo ${unit} năm ${currentYear}` });
    await donut.getByRole("button", { name: entity }).first().waitFor({ timeout: 10000 });
    await donut.getByText("348.331.982 ₫", { exact: true }).first().waitFor();
    if (group === "staff") {
      assert.equal(await donut.locator("ul button[aria-pressed]").count(), 2);
      await donut.getByRole("button", { name: /Chưa có nhân viên phụ trách.*15\.000\.000/ }).waitFor();
    } else if (group === "customer") {
      assert.equal(await donut.locator("ul button[aria-pressed]").count(), 1);
      assert.match(await donut.locator("p[aria-live]").last().innerText(), /100% doanh thu/);
    }
  }
  await page.setViewportSize({ width: 320, height: 900 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.screenshot({ path: path.join(SHOTS, "stats-annual-customer-320.png"), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 900 });

  // Switch Năm -> Tất cả 3 năm shows three period groups.
  await page.getByLabel("Năm", { exact: true }).selectOption("all");
  await waitFareSettled();
  await overview.waitFor({ timeout: 10000 });
  assert.equal(await periodGroups.count(), 3, "Tất cả 3 năm must render three year groups");

  // 4. Error & retry state
  allowErrors = true;
  mock503 = true;
  await page.getByLabel("Năm", { exact: true }).selectOption(String(currentYear));
  await page.getByText("Không tải được thống kê").waitFor({ timeout: 10000 });
  mock503 = false;
  await page.getByRole("button", { name: "Thử lại" }).click();
  await page.getByText("Thu vé và chi ghi nhận").waitFor({ timeout: 10000 });
  allowErrors = false;

  assert.deepEqual(consoleErrors, [], `Console errors: ${consoleErrors.join(" | ")}`);
  assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join(" | ")}`);
  assert.deepEqual(unexpected5xx, [], `Unexpected 5xx: ${unexpected5xx.join(" | ")}`);
  console.log("ALL_Q04_STATISTICS_BROWSER_CHECKS_PASSED");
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
