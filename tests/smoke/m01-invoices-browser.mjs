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

const PASSWORD = "InvoiceTest1234!";
const SHOTS = path.join(repoRoot, ".tmp", "invoice-shots");
mkdirSync(SHOTS, { recursive: true });

function loadPlaywright() {
  if (process.env.PLAYWRIGHT_PATH) return require(process.env.PLAYWRIGHT_PATH);
  try {
    return require("playwright");
  } catch { /* fall through */ }
  const npxRoot = path.join(process.env.LOCALAPPDATA ?? "", "npm-cache", "_npx");
  if (npxRoot && existsSync(npxRoot)) {
    for (const dir of readdirSync(npxRoot)) {
      const candidate = path.join(npxRoot, dir, "node_modules", "playwright", "index.js");
      if (existsSync(candidate)) return require(candidate);
    }
  }
  throw new Error("Playwright package not found.");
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
  const admin = await db.user.create({
    data: { email: "admin@inv.test", password_hash: passwordHash, full_name: "Quản trị Hóa đơn", phone: "0901110001", role: "Admin" },
  });
  const routeMgr = await db.user.create({
    data: { email: "routemgr@inv.test", password_hash: passwordHash, full_name: "Phạm Quản Lý Tuyến", phone: "0901110002", role: "RouteMgr" },
  });
  const customer = await db.user.create({
    data: { email: "khach@inv.test", password_hash: passwordHash, full_name: "Trần Khách Hàng", phone: "0901110003", role: "Customer" },
  });
  await db.user.createMany({ data: Array.from({ length: 10 }, (_, index) => ({
    email: `khach-${index}@inv.test`, full_name: `Khách tra cứu ${index}`, role: "Customer",
    phone: `09011101${String(index).padStart(2, "0")}`, password_hash: passwordHash,
  })) });

  const trip = await db.trip.create({
    data: {
      name: "Núi Bà Đen – Cung Ma Thiên Lãnh",
      city: "Tây Ninh",
      location_name: "Núi Bà Đen",
      length_km: "14.00",
      base_price: "500000",
      description: "Test",
      schedule_content: "Test",
    },
  });
  const vehicle = await db.vehicle.create({
    data: {
      plate_number: "51B-888.01",
      vehicle_type: "29 chỗ",
      seat_count: 15,
      seats: {
        create: Array.from({ length: 15 }, (_, idx) => ({
          seat_name: `A${String(idx + 1).padStart(2, "0")}`,
          floor_level: 1,
          x_position: idx,
          y_position: 1,
        })),
      },
    },
    include: { seats: true },
  });
  const pickup = await db.pickupPoint.create({
    data: { trip_id: trip.trip_id, name: "Ngã tư Hàng Xanh", address: "Bình Thạnh, TP.HCM" },
  });
  const dep = await db.departure.create({
    data: {
      trip_id: trip.trip_id,
      status: "Running",
      min_passengers: 2,
      invoice_owner_user_id: routeMgr.user_id,
      departure_date: new Date("2035-12-20T05:00:00+07:00"),
      booking_deadline: new Date("2035-12-19T05:00:00+07:00"),
    },
  });
  const depPickup = await db.departurePickup.create({
    data: { departure_id: dep.departure_id, pickup_id: pickup.pickup_id, pickup_time: new Date("2035-12-20T04:00:00+07:00") },
  });
  const depVehicle = await db.departureVehicle.create({
    data: { departure_id: dep.departure_id, vehicle_id: vehicle.vehicle_id },
  });
  const depSeats = [];
  for (const seat of vehicle.seats) {
    depSeats.push(await db.departureSeat.create({
      data: { dep_vehicle_id: depVehicle.dep_vehicle_id, seat_id: seat.seat_id },
    }));
  }

  let seatIdx = 0;
  const makeInvoice = async ({
    code, status, totalAmount, createdAt, expiresAt, paymentAmount, paymentCreatedAt, needsReview, ticketsSpec,
  }) => {
    const inv = await db.invoice.create({
      data: {
        customer_id: customer.user_id,
        departure_id: dep.departure_id,
        payment_code: code,
        total_amount: totalAmount,
        status,
        created_at: createdAt,
        expires_at: expiresAt,
        responsible_user_id: routeMgr.user_id,
        responsible_name_snapshot: routeMgr.full_name,
        responsible_role_snapshot: routeMgr.role,
      },
    });
    if (paymentAmount) {
      await db.payment.create({
        data: {
          invoice_id: inv.invoice_id,
          amount: paymentAmount,
          transaction_id: `TX-${code}`,
          reference_code: code,
          status: "Success",
          raw_payload: "{}",
          created_at: paymentCreatedAt ?? new Date(createdAt.getTime() + 60_000),
        },
      });
    }
    if (needsReview) {
      await db.payment.create({
        data: {
          invoice_id: inv.invoice_id,
          amount: needsReview.amount,
          transaction_id: `TX-NR-${code}`,
          reference_code: code,
          status: "NeedsReview",
          raw_payload: needsReview.reason ?? "Chờ đối soát thêm",
          created_at: needsReview.createdAt,
        },
      });
    }
    for (const spec of ticketsSpec) {
      const seat = depSeats[seatIdx++];
      if (spec.seatStatus !== "Available") {
        await db.departureSeat.update({
          where: { dep_seat_id: seat.dep_seat_id },
          data: {
            status: spec.seatStatus,
            invoice_id: inv.invoice_id,
            locked_until: spec.seatStatus === "Locked" ? expiresAt : null,
          },
        });
      }
      await db.invoiceDetail.create({
        data: {
          invoice_id: inv.invoice_id,
          dep_seat_id: seat.dep_seat_id,
          dep_pickup_id: depPickup.dep_pickup_id,
          passenger_name: spec.passengerName,
          passenger_phone: spec.phone,
          emergency_contact: "0909999999",
          health_declaration: true,
          unit_price: spec.unitPrice,
          ticket_code: spec.ticketCode,
          status: spec.status,
          check_in_status: spec.checkInStatus,
          check_in_time: spec.checkInTime ?? null,
        },
      });
    }
    return inv;
  };

  // Seed 13 invoices newest-first: Page 1 has top 10, Page 2 has oldest 3
  const futureTtl = new Date("2035-12-18T12:00:00.000Z");
  const pastTtl = new Date("2020-01-01T00:00:00.000Z");

  const extraInvoices = [];
  for (let i = 1; i <= 8; i += 1) {
    const createdAt = new Date(`2026-11-0${i}T03:00:00.000Z`);
    extraInvoices.push(await makeInvoice({
      code: `GTOLD${String(i).padStart(4, "0")}`,
      status: "Paid",
      totalAmount: "500000",
      createdAt,
      expiresAt: new Date(createdAt.getTime() + 900_000),
      paymentAmount: "500000",
      paymentCreatedAt: new Date(createdAt.getTime() + 180_000),
      ticketsSpec: [
        {
          seatStatus: "Sold",
          passengerName: `Hành khách Trang Hai #${i}`,
          phone: `090800000${i}`,
          unitPrice: "500000",
          ticketCode: `TK${String(i).padStart(20, "0")}`,
          status: "Valid",
          checkInStatus: i === 1 ? "CheckedIn" : "Pending",
          checkInTime: i === 1 ? new Date("2035-12-19T18:50:00.000Z") : null,
        },
      ],
    }));
  }

  // Legacy Cancelled invoice (must show "Đã hủy · Dữ liệu cũ" in All, NOT appear as filter option)
  const legacyCancelled = await makeInvoice({
    code: "GTLEGACANCEL",
    status: "Cancelled",
    totalAmount: "500000",
    createdAt: new Date("2026-11-09T04:00:00.000Z"),
    expiresAt: new Date("2026-11-09T04:15:00.000Z"),
    ticketsSpec: [
      {
        seatStatus: "Available",
        passengerName: "Khách Hủy Cũ",
        phone: "0908111111",
        unitPrice: "500000",
        ticketCode: null,
        status: "Cancelled",
        checkInStatus: "Pending",
      },
    ],
  });

  // Expired hold stored as Pending past TTL -> server reads as Expired
  const expiredHold = await makeInvoice({
    code: "GTEXPIRED01",
    status: "Pending",
    totalAmount: "500000",
    createdAt: new Date("2026-11-10T02:00:00.000Z"),
    expiresAt: pastTtl,
    ticketsSpec: [
      {
        seatStatus: "Available",
        passengerName: "Khách Quá Hạn",
        phone: "0908222222",
        unitPrice: "500000",
        ticketCode: null,
        status: "Pending",
        checkInStatus: "Pending",
      },
    ],
  });

  // Paid invoice missing any Success payment row -> list shows "—", detail shows "Chưa có mốc ghi nhận"
  const paidMissingSuccess = await makeInvoice({
    code: "GTNOPAYTIME",
    status: "Paid",
    totalAmount: "500000",
    createdAt: new Date("2026-11-10T10:00:00.000Z"),
    expiresAt: new Date("2026-11-10T10:15:00.000Z"),
    ticketsSpec: [
      {
        seatStatus: "Sold",
        passengerName: "Khách Thiếu Mốc TT",
        phone: "0908222333",
        unitPrice: "500000",
        ticketCode: "TK00000000000000000099",
        status: "Valid",
        checkInStatus: "Pending",
      },
    ],
  });

  // Live unexpired Pending hold -> "Chờ thanh toán" & "Giữ ghế · chờ thanh toán"
  const activeHold = await makeInvoice({
    code: "GTPENDLIVE1",
    status: "Pending",
    totalAmount: "500000",
    createdAt: new Date("2026-11-10T12:00:00.000Z"),
    expiresAt: futureTtl,
    ticketsSpec: [
      {
        seatStatus: "Locked",
        passengerName: "Khách Giữ Chỗ Live",
        phone: "0908333333",
        unitPrice: "500000",
        ticketCode: null,
        status: "Pending",
        checkInStatus: "Pending",
      },
    ],
  });

  // Newest invoice (#13): Paid with overpayment + NeedsReview transfer; UTC->VN day rollover across created/paid/check-in/departure
  const paidOver = await makeInvoice({
    code: "GTPAIDOVER1",
    status: "Paid",
    totalAmount: "1000000",
    createdAt: new Date("2026-11-10T16:30:00.000Z"), // 10/11/2026 23:30 VN
    expiresAt: new Date("2026-11-10T16:45:00.000Z"),
    paymentAmount: "1100000",
    paymentCreatedAt: new Date("2026-11-10T18:45:00.000Z"), // 11/11/2026 01:45 VN (next Vietnam day!)
    needsReview: {
      amount: "150000",
      createdAt: new Date("2026-11-10T19:05:00.000Z"), // 11/11/2026 02:05 VN
      reason: "Chuyển bổ sung chờ đối soát",
    },
    ticketsSpec: [
      {
        seatStatus: "Sold",
        passengerName: "Nguyễn Minh Khôi",
        phone: "0908444441",
        unitPrice: "500000",
        ticketCode: "TK00000000000000000101",
        status: "Valid",
        checkInStatus: "CheckedIn",
        checkInTime: new Date("2035-12-19T19:15:00.000Z"), // 20/12/2035 02:15 VN
      },
      {
        seatStatus: "Sold",
        passengerName: "Lê Thu Hà",
        phone: "0908444442",
        unitPrice: "500000",
        ticketCode: "TK00000000000000000102",
        status: "Valid",
        checkInStatus: "Pending",
      },
    ],
  });

  return { admin, routeMgr, paidOver, paidMissingSuccess, activeHold, expiredHold, legacyCancelled, firstExtra: extraInvoices[0] };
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
    headers: { origin, cookie: cookieHeader(), "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ email, password: PASSWORD, csrfToken, json: "true", callbackUrl: "/staff/invoices" }),
    redirect: "manual",
  });
  collectCookies(loginRes);
  assert.equal(loginRes.status, 200);
  return cookieHeader();
}

const { chromium } = loadPlaywright();
const database = await createTestDatabase();
const { admin, routeMgr, paidOver, paidMissingSuccess, activeHold, expiredHold, legacyCancelled, firstExtra } = await seedFixture(database.client);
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
let slowDetailDelayMs = 0;
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
let apiQueue = Promise.resolve();
await context.route(`${BASE}/**`, (route) => {
  const req = route.request();
  const url = req.url();
  const headers = { ...req.headers(), cookie: sessionCookie };
  const needsDbLock = url.includes("/api/") || req.resourceType() === "document";
  const forward = async () => {
    try {
      if (slowDetailDelayMs > 0 && /\/api\/staff\/invoices\/\d+$/.test(new URL(url).pathname)) {
        await new Promise((resolve) => setTimeout(resolve, slowDetailDelayMs));
      }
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
page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
page.on("pageerror", (e) => pageErrors.push(e.message));
page.on("response", (r) => { if (r.status() >= 500) unexpected5xx.push(`${r.status()} ${r.url()}`); });

try {
  await page.goto(`${BASE}/staff/invoices`, { waitUntil: "networkidle" });
  await page.getByRole("region", { name: "Bảng danh sách hóa đơn" }).waitFor({ timeout: 20000 });
  for (const control of [page.getByRole("tab", { name: "Hóa đơn", exact: true }), page.getByRole("button", { name: "Áp dụng bộ lọc" })]) {
    await control.evaluate(element => element.classList.add("hover:text-[#263449]"));
    await control.hover();
    const color = await control.evaluate(async element => {
      await new Promise(resolve => requestAnimationFrame(resolve));
      await Promise.all(element.getAnimations().map(animation => animation.finished));
      return getComputedStyle(element).color;
    });
    assert.equal(color, "rgb(255, 255, 255)", "Active blue controls must retain white text on hover");
    await control.evaluate(element => element.classList.remove("hover:text-[#263449]"));
  }
  const invoiceList = page.getByRole("region", { name: "Bảng danh sách hóa đơn" });
  assert.deepEqual((await invoiceList.getByRole("columnheader").allTextContents()).map(text => text.trim()),
    ["Hóa đơn", "Mã thanh toán", "Đặt lúc", "Thanh toán lúc", "Khách hàng", "Chuyến", "Tổng tiền", "Trạng thái"]);
  await page.screenshot({ path: path.join(SHOTS, "invoice-master-1440.png"), fullPage: true });
  const bookingHandle = invoiceList.getByRole("separator", { name: "Độ rộng cột Đặt lúc" });
  const bookingHeading = invoiceList.getByRole("columnheader", { name: /^Đặt lúc/ });
  const initialBookingWidth = (await bookingHeading.boundingBox()).width;
  await bookingHandle.press("ArrowRight");
  assert.equal(Number(await bookingHandle.getAttribute("aria-valuenow")), 162);
  const handleBox = await bookingHandle.boundingBox();
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(handleBox.x + handleBox.width / 2 + 34, handleBox.y + handleBox.height / 2, { steps: 3 });
  await page.mouse.up();
  assert.ok((await bookingHeading.boundingBox()).width >= initialBookingWidth + 40);

  // 1. Everyday invoice status filter must exclude legacy Cancelled
  const filterValues = await page.locator("#m01-invoice-status option").evaluateAll(
    (opts) => opts.map((opt) => ({ value: opt.getAttribute("value"), label: opt.textContent })),
  );
  assert.deepEqual(filterValues.map((o) => o.value), ["all", "Paid", "Pending", "Expired"]);
  assert.ok(!filterValues.some((o) => o.label?.includes("Đã hủy")));

  // Open from a regular cell and verify the full desktop master–detail layout.
  const paidRow = page.getByRole("row").filter({
    has: page.getByRole("button", { name: `Xem hóa đơn #${paidOver.invoice_id}` }),
  });
  const rowBackground = () => paidRow.evaluate(row => getComputedStyle(row).backgroundColor);
  const restingRow = await rowBackground();
  await paidRow.getByRole("cell").first().hover();
  const hoveredRow = await rowBackground();
  assert.equal(hoveredRow, "rgb(219, 234, 251)", "The row hover should be visible against the striped table");
  assert.notEqual(hoveredRow, restingRow);
  await paidRow.getByRole("cell").first().click();
  await page.getByRole("heading", { name: `Hóa đơn #${paidOver.invoice_id}` }).waitFor({ timeout: 10000 });
  assert.equal(await bookingHandle.count(), 0, "The compact list must use its own column widths");
  await page.getByText("Tiền thực nhận", { exact: true }).waitFor({ timeout: 10000 });
  const tickets = page.getByRole("table", { name: "Vé trong hóa đơn" });
  assert.deepEqual(await tickets.getByRole("columnheader").allTextContents(), [
    "Ghế · Hành khách", "Điểm đón", "Giá/ghế", "Vé và lên xe",
  ]);
  assert.equal(await tickets.evaluate(table => getComputedStyle(table).display), "table");
  const assertAlignedColumns = async width => {
    const [masterColumns, detailColumns] = await Promise.all([
      invoiceList.locator("thead").boundingBox(), tickets.locator("thead").boundingBox(),
    ]);
    assert.ok(masterColumns && detailColumns && Math.abs(masterColumns.y - detailColumns.y) <= 1
      && Math.abs(masterColumns.height - detailColumns.height) <= 1,
    `Both column header rows must line up at ${width}px: ${JSON.stringify({ masterColumns, detailColumns })}`);
  };
  await assertAlignedColumns(1440);
  assert.equal(await rowBackground(), "rgb(196, 217, 246)", "The open row needs a persistent, distinct selection fill");
  const highlightedOutline = await paidRow.evaluate(row => getComputedStyle(row).outlineStyle);
  assert.equal(highlightedOutline, "solid", "Selection also has a visible perimeter");

  const layoutCheck = await page.evaluate((openId) => {
    const tableRegion = document.querySelector('[aria-label="Bảng danh sách hóa đơn"]');
    const list = tableRegion?.closest('section[aria-label="Danh sách hóa đơn"]');
    const splitGrid = tableRegion?.closest(".xl\\:grid");
    const detailAside = document.querySelector("main aside");
    const filters = document.querySelector('form[aria-label="Lọc hóa đơn"]');
    const ths = [...(tableRegion?.querySelectorAll("thead th") ?? [])];
    const colTitles = ths.map((th) => ({
      text: th.textContent?.trim(),
      visible: th.offsetWidth > 0 && getComputedStyle(th).display !== "none",
    }));
    const firstTh = ths[0];
    const rowFirstCell = document.querySelector(`button[aria-label="Xem hóa đơn #${openId}"]`)?.closest("th");
    return {
      splitWidth: splitGrid?.getBoundingClientRect().width ?? 0,
      detailWidth: detailAside?.getBoundingClientRect().width ?? 0,
      tablePaneWidth: tableRegion?.getBoundingClientRect().width ?? 0,
      tableScrollWidth: tableRegion?.scrollWidth,
      tableClientWidth: tableRegion?.clientWidth,
      tablePaneX: tableRegion?.getBoundingClientRect().x ?? 0,
      detailX: detailAside?.getBoundingClientRect().x ?? 0,
      listTop: list?.getBoundingClientRect().top ?? 0,
      detailTop: detailAside?.getBoundingClientRect().top ?? 0,
      filterBottom: filters?.getBoundingClientRect().bottom ?? 0,
      filterWidth: filters?.getBoundingClientRect().width ?? 0,
      colTitles,
      stickyPos: firstTh ? getComputedStyle(firstTh).position : "",
      cellBg: rowFirstCell ? getComputedStyle(rowFirstCell).backgroundColor : "",
    };
  }, paidOver.invoice_id);

  assert.ok(layoutCheck.tablePaneX < layoutCheck.detailX, "Desktop 1440px must show 2 side-by-side panes");
  assert.ok(Math.abs(layoutCheck.listTop - layoutCheck.detailTop) <= 1, "Master and detail must start on the same line");
  assert.ok(layoutCheck.filterBottom <= layoutCheck.detailTop && Math.abs(layoutCheck.filterWidth - layoutCheck.splitWidth) <= 1,
    "Filters must span both panes above the split");
  assert.ok(Math.abs(layoutCheck.tablePaneWidth - layoutCheck.detailWidth) <= 16,
    `Desktop 1440px must split 50/50 (${layoutCheck.tablePaneWidth} vs ${layoutCheck.detailWidth})`);
  assert.ok(layoutCheck.detailWidth >= 500, `Detail pane too narrow: ${layoutCheck.detailWidth}px`);
  assert.ok(layoutCheck.tablePaneWidth < layoutCheck.splitWidth, "The table should contract while detail is open");
  assert.equal(layoutCheck.tableScrollWidth, layoutCheck.tableClientWidth, "All invoice columns should fit at 1440px");
  assert.deepEqual(
    layoutCheck.colTitles,
    [
      { text: "Hóa đơn", visible: true },
      { text: "Đặt lúc", visible: true },
      { text: "Thanh toán lúc", visible: true },
      { text: "Khách & chuyến", visible: true },
      { text: "Tổng tiền", visible: true },
      { text: "Trạng thái", visible: true },
    ],
    "All 6 invoice table columns must stay visible when detail is open",
  );
  const paidOverRowText = (await paidRow.innerText()).replace(/\s+/g, " ");
  assert.ok(paidOverRowText.includes("10/11/2026") && paidOverRowText.includes("23:30"), `Expected Đặt lúc 10/11/2026 23:30 in row (${paidOverRowText})`);
  const paidAtTime = paidRow.locator("td:nth-child(3) time");
  assert.equal(await paidAtTime.getAttribute("datetime"), "2026-11-10T18:45:00.000Z");
  assert.equal(await paidAtTime.getAttribute("title"), "11/11/2026 01:45");
  assert.ok(!paidOverRowText.includes("20/12/2035"), "Departure time must not appear inside master invoice row");

  const unpaidRow = page.getByRole("row").filter({
    has: page.getByRole("button", { name: `Xem hóa đơn #${activeHold.invoice_id}` }),
  });
  assert.equal((await unpaidRow.locator("td:nth-child(3)").innerText()).trim(), "—", "Unpaid invoice list cell must show — in Thanh toán lúc");
  const missingSuccessRow = page.getByRole("row").filter({
    has: page.getByRole("button", { name: `Xem hóa đơn #${paidMissingSuccess.invoice_id}` }),
  });
  assert.equal((await missingSuccessRow.locator("td:nth-child(3)").innerText()).trim(), "—", "Paid invoice without Success payment must show — in list");

  assert.equal(layoutCheck.stickyPos, "sticky");
  assert.notEqual(layoutCheck.cellBg, "rgba(0, 0, 0, 0)", "Sticky ID cell must have a solid opaque background");

  // At 1280px and 1920px split view must fit 50/50 without unwanted horizontal scrollbars on desktop.
  await page.setViewportSize({ width: 1280, height: 900 });
  assert.equal(await tickets.evaluate(table => getComputedStyle(table).display), "table");
  await assertAlignedColumns(1280);
  const layout1280 = await page.evaluate(() => {
    const region = document.querySelector('[aria-label="Bảng danh sách hóa đơn"]');
    const aside = document.querySelector("main aside");
    return {
      scrollWidth: region?.scrollWidth ?? 0,
      clientWidth: region?.clientWidth ?? 0,
      leftWidth: region?.getBoundingClientRect().width ?? 0,
      rightWidth: aside?.getBoundingClientRect().width ?? 0,
    };
  });
  assert.equal(layout1280.scrollWidth, layout1280.clientWidth, `All invoice columns should fit at 1280px split view (${layout1280.scrollWidth} vs ${layout1280.clientWidth})`);
  assert.ok(Math.abs(layout1280.leftWidth - layout1280.rightWidth) <= 16, `1280px split must be 50/50 (${layout1280.leftWidth} vs ${layout1280.rightWidth})`);
  await page.screenshot({ path: path.join(SHOTS, "invoice-split-1280.png"), fullPage: true });

  await page.setViewportSize({ width: 1920, height: 1080 });
  await assertAlignedColumns(1920);
  const layout1920 = await page.evaluate(() => {
    const region = document.querySelector('[aria-label="Bảng danh sách hóa đơn"]');
    const aside = document.querySelector("main aside");
    return {
      scrollWidth: region?.scrollWidth ?? 0,
      clientWidth: region?.clientWidth ?? 0,
      leftWidth: region?.getBoundingClientRect().width ?? 0,
      rightWidth: aside?.getBoundingClientRect().width ?? 0,
    };
  });
  assert.equal(layout1920.scrollWidth, layout1920.clientWidth, "All invoice columns should fit at 1920px split view");
  assert.ok(Math.abs(layout1920.leftWidth - layout1920.rightWidth) <= 16, `1920px split must be 50/50 (${layout1920.leftWidth} vs ${layout1920.rightWidth})`);
  await page.screenshot({ path: path.join(SHOTS, "invoice-split-1920.png"), fullPage: true });

  await page.setViewportSize({ width: 1440, height: 900 });

  // Verify closing with × (Đóng chi tiết) during slow detail load + Escape + reopening same row cleanly
  slowDetailDelayMs = 450;
  await page.getByRole("button", { name: `Xem hóa đơn #${activeHold.invoice_id}` }).click();
  await page.getByRole("heading", { name: `Hóa đơn #${activeHold.invoice_id}` }).waitFor({ timeout: 5000 });
  await page.getByRole("button", { name: "Đóng chi tiết" }).click();
  assert.equal(await page.locator("main aside").count(), 0, "Clicking Đóng chi tiết during load must close pane immediately");
  await page.waitForTimeout(600);
  slowDetailDelayMs = 0;
  assert.equal(await page.locator("main aside").count(), 0, "Late response after closing must NOT reopen invoice detail pane");

  // Reopen same row, close via Escape (verify focus restored & desktop highlight cleared), then reopen same row again
  const paidBtnDesktop = page.getByRole("button", { name: `Xem hóa đơn #${paidOver.invoice_id}` });
  await paidBtnDesktop.click();
  await page.getByRole("heading", { name: `Hóa đơn #${paidOver.invoice_id}` }).waitFor({ timeout: 5000 });
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("main aside").count(), 0, "Escape must close open invoice detail pane");
  await page.waitForFunction(
    (expectedId) => document.activeElement?.getAttribute("aria-label") === `Xem hóa đơn #${expectedId}`,
    paidOver.invoice_id,
    { timeout: 5000 },
  );
  const deselectedClasses = await paidRow.getAttribute("class");
  assert.ok(!deselectedClasses?.includes("bg-[#E8EEF8]"), "Desktop close must clear active row highlight");
  await paidBtnDesktop.click();
  await page.getByRole("heading", { name: `Hóa đơn #${paidOver.invoice_id}` }).waitFor({ timeout: 10000 });
  await page.getByText("Tiền thực nhận", { exact: true }).waitFor({ timeout: 10000 });

  // Verify right pane order (tickets above invoice summary) & separated dates + payment breakdown
  const detailCheck = await page.evaluate(() => {
    const ticketList = document.querySelector('section[aria-label="Chi tiết vé"]');
    const infoHeading = [...document.querySelectorAll("h3")].find((h) => h.textContent?.includes("Thông tin hóa đơn"));
    const detail = document.querySelector("main aside");
    const bodyText = (detail?.innerText ?? "").replace(/\s+/g, " ");
    return {
      ticketsBeforeInfo: (ticketList?.getBoundingClientRect().y ?? 9999) < (infoHeading?.getBoundingClientRect().y ?? 0),
      bodyText,
      textContent: (detail?.textContent ?? "").replace(/\s+/g, " "),
    };
  });
  assert.ok(detailCheck.ticketsBeforeInfo, "Ticket list must appear before invoice summary in right pane");
  assert.ok(detailCheck.textContent.includes("Giá ghế theo chuyến 500.000 đ"));
  assert.ok(detailCheck.bodyText.includes("Thanh toán"), "Expected Thanh toán section");
  assert.ok(detailCheck.bodyText.includes("Tổng tiền vé"));
  assert.ok(detailCheck.bodyText.includes("1.000.000 đ"));
  assert.ok(detailCheck.bodyText.includes("Thanh toán lúc"), "Expected Thanh toán lúc label");
  assert.ok(detailCheck.bodyText.includes("11/11/2026 01:45"), "Expected UTC rollover Thanh toán lúc 11/11/2026 01:45");
  assert.ok(detailCheck.bodyText.includes("Tiền thực nhận 1.100.000 đ"));
  assert.ok(detailCheck.bodyText.includes("Đối soát") && detailCheck.bodyText.includes("Ghi nhận giao dịch lúc: 11/11/2026 02:05"), "Expected Đối soát block with NeedsReview timestamp");
  assert.ok(detailCheck.bodyText.includes("Thông tin đặt vé"), "Expected Thông tin đặt vé section");
  assert.ok(detailCheck.bodyText.includes("Đặt lúc") && detailCheck.bodyText.includes("10/11/2026 23:30"));
  assert.ok(detailCheck.bodyText.includes("Khởi hành lúc: 20/12/2035 05:00"));
  assert.ok(detailCheck.textContent.includes("Lên xe lúc: 20/12/2035 02:15"), "Expected check_in_time in VN time");
  assert.ok(!detailCheck.bodyText.includes("Giữ ghế đến") && !detailCheck.bodyText.includes("Giữ ghế hết hạn lúc"));

  await page.screenshot({ path: path.join(SHOTS, "invoice-split-1440.png"), fullPage: true });

  // Capture print view @ 1440px
  await page.emulateMedia({ media: "print" });
  const printHiddenTable = await page.getByRole("region", { name: "Bảng danh sách hóa đơn" }).isVisible();
  assert.equal(printHiddenTable, false, "Master list must stay hidden in @media print");
  assert.equal(await page.getByRole("heading", { name: `Hóa đơn #${paidOver.invoice_id}` }).isVisible(), true);
  await page.screenshot({ path: path.join(SHOTS, "invoice-print-1440.png"), fullPage: true });
  await page.emulateMedia({ media: "screen" });

  // Customer history only contains a summary. It must use matching columns and open the same complete invoice.
  await page.getByRole("button", { name: "Lịch sử đặt vé", exact: true }).click();
  await page.locator('[aria-label="Bảng lịch sử đặt vé của khách"]').waitFor({ timeout: 10000 });
  const custTableCols = await page.locator('[aria-label="Bảng lịch sử đặt vé của khách"] thead th').allTextContents();
  assert.deepEqual(custTableCols.map(c => c.trim()), [
    "Hóa đơn", "Đặt lúc", "Thanh toán lúc", "Chuyến khởi hành", "Tổng tiền", "Trạng thái",
  ]);
  const historyRow = page.locator('[aria-label="Bảng lịch sử đặt vé của khách"]').getByRole("row").filter({
    has: page.getByRole("button", { name: `Xem hóa đơn #${paidOver.invoice_id}` }),
  });
  assert.equal(await historyRow.locator("td:nth-child(3) time").getAttribute("datetime"),
    "2026-11-10T18:45:00.000Z");
  await page.getByRole("button", { name: `Xem hóa đơn #${paidOver.invoice_id}` }).click();
  await page.getByText("Tiền thực nhận", { exact: true }).waitFor({ timeout: 10000 });
  await tickets.getByText("Ngã tư Hàng Xanh").first().waitFor();

  // Verify Tra cứu vé tab columns: Khởi hành lúc & Lên xe lúc
  await page.getByRole("tab", { name: "Tra cứu vé", exact: true }).click();
  await page.locator('[aria-label="Bảng tra cứu vé theo chuyến và khách"]').waitFor({ timeout: 10000 });
  const ticketTabCols = await page.locator('[aria-label="Bảng tra cứu vé theo chuyến và khách"] thead th').allTextContents();
  assert.deepEqual(ticketTabCols.map(c => c.trim()), [
    "Ghế", "Hành khách", "Số điện thoại", "ID chi tiết vé", "Khởi hành lúc", "Lên xe lúc",
    "Hóa đơn", "Mã thanh toán", "Chuyến", "Đơn giá", "Trạng thái vé", "Điểm danh",
  ]);
  const ticketTabBody = await page.locator('[aria-label="Bảng tra cứu vé theo chuyến và khách"] tbody').innerText();
  assert.ok(ticketTabBody.includes("20/12/2035") && ticketTabBody.includes("02:15"), "Ticket search table must show Lên xe lúc");

  await page.getByRole("tab", { name: "Hóa đơn", exact: true }).click();

  // Paid invoice without Success payment -> "Chưa có mốc ghi nhận" in detail
  await page.getByRole("button", { name: `Xem hóa đơn #${paidMissingSuccess.invoice_id}` }).click();
  await page.getByText("Chưa có mốc ghi nhận", { exact: true }).waitFor({ timeout: 10000 });

  // Switching invoices shows the applicable hold and boarding information.
  await page.getByRole("button", { name: `Xem hóa đơn #${activeHold.invoice_id}` }).click();
  await tickets.getByText("Giữ ghế · chờ thanh toán").waitFor({ timeout: 10000 });
  const activeHoldText = await page.locator("main aside").innerText();
  assert.ok(activeHoldText.includes("Giữ ghế đến"), "Active Pending hold must show the deadline");
  assert.ok(!/lên xe|Vắng mặt|Không áp dụng/.test((await tickets.getByRole("cell").allTextContents()).join(" ")),
    "No boarding label is needed for a held ticket");

  await page.getByRole("button", { name: `Xem hóa đơn #${expiredHold.invoice_id}` }).click();
  await tickets.getByText("Không còn hiệu lực do hết hạn giữ ghế").waitFor({ timeout: 10000 });
  const expiredText = await page.locator("main aside").innerText();
  assert.ok(expiredText.includes("Hết hạn giữ ghế"));
  assert.ok(expiredText.includes("Giữ ghế hết hạn lúc"));
  assert.ok(!/lên xe|Vắng mặt|Không áp dụng/.test((await tickets.getByRole("cell").allTextContents()).join(" ")));

  await page.getByRole("button", { name: `Xem hóa đơn #${legacyCancelled.invoice_id}` }).click();
  await tickets.getByText("Không còn hiệu lực").waitFor({ timeout: 10000 });
  const cancelText = await page.locator("main aside").innerText();
  assert.ok(cancelText.includes("Đã hủy · Dữ liệu cũ") && !cancelText.includes("Không áp dụng"));

  // 4. Narrow viewports (1024, 768, 320px): 1 pane at a time, screenshots, and "Về danh sách" preserves filter/page/scroll/opened row + focus
  await page.getByRole("button", { name: `Xem hóa đơn #${paidOver.invoice_id}` }).click();
  await page.getByRole("heading", { name: `Hóa đơn #${paidOver.invoice_id}` }).waitFor({ timeout: 10000 });
  await tickets.waitFor();
  for (const width of [1024, 768, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(150);
    const listVisibleNarrow = await page.getByRole("region", { name: "Bảng danh sách hóa đơn" }).isVisible();
    assert.equal(listVisibleNarrow, false, `Narrow viewport @ ${width}px must show only 1 pane while detail is open`);
    assert.equal(await page.getByRole("button", { name: /Về danh sách/ }).isVisible(), true);
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    assert.ok(overflow.scrollWidth <= overflow.innerWidth, `Overflow @ ${width}px: ${overflow.scrollWidth} > ${overflow.innerWidth}`);
    assert.equal(await tickets.evaluate(table => getComputedStyle(table).display), width === 320 ? "block" : "table");
    await page.screenshot({ path: path.join(SHOTS, `invoice-${width}.png`), fullPage: true });
  }

  // Test mobile Page 2 + scrollY + Về danh sách focus/scroll/highlight preservation @ 320px
  await page.getByRole("button", { name: /Về danh sách/ }).click();
  await page.getByRole("region", { name: "Bảng danh sách hóa đơn" }).waitFor({ timeout: 5000 });
  const mobilePinCheck = await page.evaluate((openId) => {
    const region = document.querySelector('[aria-label="Bảng danh sách hóa đơn"]');
    const cell = document.querySelector(`button[aria-label="Xem hóa đơn #${openId}"]`)?.closest("th");
    const beforeX = cell.getBoundingClientRect().x;
    region.scrollLeft = 240;
    const afterX = cell.getBoundingClientRect().x;
    const scrollLeft = region.scrollLeft;
    region.scrollLeft = 0;
    return { beforeX, afterX, scrollLeft };
  }, paidOver.invoice_id);
  assert.ok(mobilePinCheck.scrollLeft > 0, "Table region must scroll horizontally on 320px mobile");
  assert.ok(Math.abs(mobilePinCheck.beforeX - mobilePinCheck.afterX) <= 1, `Sticky column moved on scroll: ${mobilePinCheck.beforeX} -> ${mobilePinCheck.afterX}`);
  await page.getByRole("button", { name: "Trang sau" }).click();
  const invoicePager = page.getByRole("navigation", { name: "Phân trang hóa đơn" });
  await invoicePager.getByText("Trang 2 / 2", { exact: true }).waitFor({ timeout: 10000 });
  await page.evaluate(() => window.scrollTo(0, 200));
  const targetBtn = page.getByRole("button", { name: `Xem hóa đơn #${firstExtra.invoice_id}` });
  await targetBtn.focus();
  const savedScrollY = await page.evaluate(() => window.scrollY);
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: `Hóa đơn #${firstExtra.invoice_id}` }).waitFor({ timeout: 10000 });
  await page.getByRole("button", { name: /Về danh sách/ }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("region", { name: "Bảng danh sách hóa đơn" }).waitFor({ timeout: 5000 });
  await invoicePager.getByText("Trang 2 / 2", { exact: true }).waitFor({ timeout: 5000 });
  await page.waitForFunction(
    (expectedId) => document.activeElement?.getAttribute("aria-label") === `Xem hóa đơn #${expectedId}`,
    firstExtra.invoice_id,
    { timeout: 5000 },
  );
  const restored = await page.evaluate((expectedId) => {
    const row = document.querySelector(`button[aria-label="Xem hóa đơn #${expectedId}"]`)?.closest("tr");
    return { scrollY: window.scrollY, rowClasses: row?.className ?? "" };
  }, firstExtra.invoice_id);
  assert.ok(Math.abs(restored.scrollY - savedScrollY) <= 40, `Expected restored scroll ~${savedScrollY}, got ${restored.scrollY}`);
  assert.ok(restored.rowClasses.includes("bg-[#E8EEF8]"), "Last opened row must keep highlight after Về danh sách");

  await page.getByRole("tab", { name: "Theo khách hàng" }).click();
  const customerSearch = page.getByLabel("Tìm khách hàng theo họ tên, email hoặc số điện thoại");
  const customersResponse = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === "/api/staff/customers" && !url.searchParams.has("q");
  });
  await customerSearch.fill("");
  await page.getByRole("search", { name: "Lọc lịch sử khách hàng" })
    .getByRole("button", { name: "Áp dụng bộ lọc", exact: true }).click();
  const firstCustomersPage = await customersResponse;
  assert.equal(firstCustomersPage.status(), 200);
  const { pagination: customerPagination } = (await firstCustomersPage.json()).data;
  assert.equal(customerPagination.totalPages, 2, `Expected two pages of customers: ${JSON.stringify(customerPagination)}`);
  const customerPager = page.getByRole("navigation", { name: "Phân trang khách hàng có hóa đơn" });
  await customerPager.getByText("Trang 1 / 2", { exact: true }).waitFor();
  assert.equal(await customerPager.getByRole("button", { name: "Trang trước" }).isDisabled(), true);
  await customerPager.getByRole("button", { name: "Trang sau" }).click();
  await customerPager.getByText("Trang 2 / 2", { exact: true }).waitFor();
  assert.equal(await customerPager.getByRole("button", { name: "Trang sau" }).isDisabled(), true);
  await customerSearch.fill("Trần Khách Hàng");
  await page.getByRole("search", { name: "Lọc lịch sử khách hàng" })
    .getByRole("button", { name: "Áp dụng bộ lọc", exact: true }).click();
  await page.getByRole("region", { name: "Danh sách khách hàng" }).getByText("Trần Khách Hàng", { exact: true }).waitFor();
  assert.equal(await customerPager.count(), 0);

  // Verify RouteMgr scoping on /staff/invoices
  const rmCookie = await signInAsStaff(BASE, ORIGIN, routeMgr.email);
  const rmContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  let rmQueue = Promise.resolve();
  await rmContext.route(`${BASE}/**`, (route) => {
    const req = route.request();
    const url = req.url();
    const headers = { ...req.headers(), cookie: rmCookie };
    const needsDbLock = url.includes("/api/") || req.resourceType() === "document";
    const forward = async () => {
      try { await route.fulfill({ response: await route.fetch({ headers }) }); }
      catch { await route.abort().catch(() => {}); }
    };
    if (!needsDbLock) return forward();
    const task = rmQueue.then(forward);
    rmQueue = task.catch(() => {});
    return task;
  });
  const rmPage = await rmContext.newPage();
  await rmPage.goto(`${BASE}/staff/invoices`, { waitUntil: "networkidle" });
  await rmPage.getByRole("region", { name: "Bảng danh sách hóa đơn" }).waitFor({ timeout: 20000 });
  assert.equal(await rmPage.locator("#m01-responsible-staff").count(), 0, "RouteMgr must NOT see Admin staff filter");
  await rmPage.getByRole("button", { name: `Xem hóa đơn #${paidOver.invoice_id}` }).click();
  await rmPage.getByText("11/11/2026 01:45").waitFor({ timeout: 10000 });
  await rmContext.close();

  assert.deepEqual(consoleErrors, [], `Console errors: ${consoleErrors.join(" | ")}`);
  assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join(" | ")}`);
  assert.deepEqual(unexpected5xx, [], `Unexpected 5xx: ${unexpected5xx.join(" | ")}`);
  console.log("ALL_M01_INVOICES_BROWSER_CHECKS_PASSED");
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
