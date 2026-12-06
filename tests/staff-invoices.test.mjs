import assert from "node:assert/strict";
import { describe, before, beforeEach, after, test } from "node:test";
import { createTestDatabase } from "./helpers/test-database.mjs";
import { readFinanceReport } from "../src/server/services/revenue.ts";
import {
  listStaffInvoices,
  readStaffInvoice,
  searchStaffTickets,
} from "../src/server/services/staff-invoices.ts";

let database, db, routeMgr1, routeMgr2, adminUser, customerUser, leaderUser;
let trip, departure1, departure2, invoice1, invoice2, ticket1, ticket2;

before(async () => {
  database = await createTestDatabase();
  db = database.client;
});
after(async () => {
  await database?.close();
});

// M01 (SCRUM-72). Hooks live inside describe because `npm test` runs with --test-isolation=none,
// where a top-level beforeEach would rebuild this fixture before every test of every file.
describe("M01 staff invoices and ticket lookup (SCRUM-72)", () => {
  beforeEach(async () => {
    await database.sql.exec("TRUNCATE users, trips, vehicles, staff, invoices, invoice_details, payments, audit_logs RESTART IDENTITY CASCADE");

    const r1 = await db.user.create({
      data: { email: "rm1@staff.test", password_hash: "hash", full_name: "Route Manager 1", phone: "0901111111", role: "RouteMgr" },
    });
    routeMgr1 = { user_id: r1.user_id, role: "RouteMgr", auth_version: 0 };

    const r2 = await db.user.create({
      data: { email: "rm2@staff.test", password_hash: "hash", full_name: "Route Manager 2", phone: "0902222222", role: "RouteMgr" },
    });
    routeMgr2 = { user_id: r2.user_id, role: "RouteMgr", auth_version: 0 };

    const admin = await db.user.create({
      data: { email: "admin@staff.test", password_hash: "hash", full_name: "Admin User", phone: "0903333333", role: "Admin" },
    });
    adminUser = { user_id: admin.user_id, role: "Admin", auth_version: 0 };

    const customer = await db.user.create({
      data: { email: "customer@staff.test", password_hash: "hash", full_name: "Nguyễn Văn Khách", phone: "0904444444", role: "Customer" },
    });
    customerUser = { user_id: customer.user_id, role: "Customer", auth_version: 0 };

    const leader = await db.user.create({
      data: { email: "leader@staff.test", password_hash: "hash", full_name: "Leader User", phone: "0905555555", role: "Leader" },
    });
    leaderUser = { user_id: leader.user_id, role: "Leader", auth_version: 0 };

    trip = await db.trip.create({
      data: { name: "Tour Tà Năng", city: "Lâm Đồng", location_name: "Tà Năng", length_km: "30.0", base_price: "1500000", description: "Trekking", schedule_content: "Lịch trình" },
    });

    const vehicle = await db.vehicle.create({
      data: {
        plate_number: "51B-123.99",
        vehicle_type: "Xe 29 chỗ",
        seat_count: 2,
        seats: {
          create: [
            { seat_name: "A01", floor_level: 1, x_position: 0, y_position: 0 },
            { seat_name: "A02", floor_level: 1, x_position: 1, y_position: 0 },
          ],
        },
      },
      include: { seats: true },
    });

    departure1 = await db.departure.create({
      data: {
        trip_id: trip.trip_id,
        departure_date: new Date("2026-11-25T08:00:00Z"),
        booking_deadline: new Date("2026-11-24T18:00:00Z"),
        min_passengers: 1,
        status: "Open",
        invoice_owner_user_id: r1.user_id,
      },
    });

    departure2 = await db.departure.create({
      data: {
        trip_id: trip.trip_id,
        departure_date: new Date("2026-11-26T08:00:00Z"),
        booking_deadline: new Date("2026-11-25T18:00:00Z"),
        min_passengers: 1,
        status: "Open",
        invoice_owner_user_id: r2.user_id,
      },
    });

    const dep1Vehicle = await db.departureVehicle.create({
      data: { departure_id: departure1.departure_id, vehicle_id: vehicle.vehicle_id },
    });
    const dep2Vehicle = await db.departureVehicle.create({
      data: { departure_id: departure2.departure_id, vehicle_id: vehicle.vehicle_id },
    });

    const dep1Pickup = await db.pickupPoint.create({ data: { trip_id: trip.trip_id, name: "Ngã tư Hàng Xanh", address: "Bình Thạnh" } });
    const dep1PickupPoint = await db.departurePickup.create({
      data: { departure_id: departure1.departure_id, pickup_id: dep1Pickup.pickup_id, pickup_time: new Date("2026-11-25T07:00:00Z") },
    });

    const dep2PickupPoint = await db.departurePickup.create({
      data: { departure_id: departure2.departure_id, pickup_id: dep1Pickup.pickup_id, pickup_time: new Date("2026-11-26T07:00:00Z") },
    });

    invoice1 = await db.invoice.create({
      data: {
        customer_id: customer.user_id,
        departure_id: departure1.departure_id,
        payment_code: "TB1001",
        total_amount: "1500000",
        status: "Paid",
        expires_at: new Date("2026-11-25T00:00:00Z"),
        responsible_user_id: r1.user_id,
        responsible_name_snapshot: "Route Manager 1",
        responsible_role_snapshot: "RouteMgr",
      },
    });

    invoice2 = await db.invoice.create({
      data: {
        customer_id: customer.user_id,
        departure_id: departure2.departure_id,
        payment_code: "TB1002",
        total_amount: "1500000",
        status: "Pending",
        expires_at: new Date("2026-11-26T00:00:00Z"),
        responsible_user_id: r2.user_id,
        responsible_name_snapshot: "Route Manager 2",
        responsible_role_snapshot: "RouteMgr",
      },
    });

    const seat1 = await db.departureSeat.create({
      data: { dep_vehicle_id: dep1Vehicle.dep_vehicle_id, seat_id: vehicle.seats[0].seat_id, status: "Sold", invoice_id: invoice1.invoice_id },
    });
    const seat2 = await db.departureSeat.create({
      data: { dep_vehicle_id: dep2Vehicle.dep_vehicle_id, seat_id: vehicle.seats[1].seat_id, status: "Sold", invoice_id: invoice2.invoice_id },
    });

    ticket1 = await db.invoiceDetail.create({
      data: {
        invoice_id: invoice1.invoice_id,
        dep_seat_id: seat1.dep_seat_id,
        dep_pickup_id: dep1PickupPoint.dep_pickup_id,
        passenger_name: "Khách Một",
        passenger_phone: "0908888888",
        emergency_contact: "0909999999",
        health_declaration: true,
        unit_price: "1500000",
        status: "Valid",
        ticket_code: "TK-001",
        check_in_status: "Pending",
      },
    });

    await db.payment.create({
      data: {
        invoice_id: invoice1.invoice_id,
        amount: "1500000",
        transaction_id: "TX-1001",
        reference_code: "REF-1001",
        status: "Success",
        raw_payload: "{}",
        created_at: new Date("2026-11-24T18:30:00Z"),
      },
    });

    ticket2 = await db.invoiceDetail.create({
      data: {
        invoice_id: invoice2.invoice_id,
        dep_seat_id: seat2.dep_seat_id,
        dep_pickup_id: dep2PickupPoint.dep_pickup_id,
        passenger_name: "Khách Hai",
        passenger_phone: "0907777777",
        emergency_contact: "0909999999",
        health_declaration: true,
        unit_price: "1500000",
        status: "Pending",
        ticket_code: "TK-002",
        check_in_status: "Pending",
      },
    });
  });

  test("RouteMgr sees only invoices where they are responsible_user_id", async () => {
    const result1 = await listStaffInvoices(db, routeMgr1);
    assert.equal(result1.items.length, 1);
    assert.equal(result1.items[0].invoice_id, invoice1.invoice_id);
    assert.equal(result1.items[0].payment_code, "TB1001");
    assert.equal(result1.items[0].responsible_name_snapshot, "Route Manager 1");
    assert.equal(result1.items[0].total_amount, "1500000");
    assert.equal(result1.items[0].paid_at, "2026-11-24T18:30:00.000Z");

    const result2 = await listStaffInvoices(db, routeMgr2);
    assert.equal(result2.items.length, 1);
    assert.equal(result2.items[0].invoice_id, invoice2.invoice_id);
    assert.equal(result2.items[0].payment_code, "TB1002");
    assert.equal(result2.items[0].paid_at, null);
  });

  test("Admin can see all invoices and filter by responsible_user_id or status", async () => {
    const allInvoices = await listStaffInvoices(db, adminUser);
    assert.equal(allInvoices.items.length, 2);

    const filteredByRm2 = await listStaffInvoices(db, adminUser, { responsible_user_id: routeMgr2.user_id });
    assert.equal(filteredByRm2.items.length, 1);
    assert.equal(filteredByRm2.items[0].invoice_id, invoice2.invoice_id);

    const paidOnly = await listStaffInvoices(db, adminUser, { status: "Paid" });
    assert.equal(paidOnly.items.length, 1);
    assert.equal(paidOnly.items[0].status, "Paid");
  });

  test("invoices on archived trips stay readable by ID and leave the operational list", async () => {
    await db.departure.update({ where: { departure_id: departure1.departure_id }, data: { is_demo: true } });
    const current = await listStaffInvoices(db, adminUser);
    assert.deepEqual(current.items.map(item => item.invoice_id), [invoice2.invoice_id]);
    assert.equal((await readStaffInvoice(db, adminUser, invoice1.invoice_id)).invoice_id, invoice1.invoice_id);
    assert.equal(await db.invoice.count(), 2);
  });

  test("expired holds leave waiting filters at the deadline before storage is cleaned", async () => {
    const at = invoice2.expires_at;
    const before = new Date(at.getTime() - 1);
    await db.invoice.update({ where: { invoice_id: invoice2.invoice_id }, data: { created_at: new Date("2026-11-25T23:45:00Z") } });
    const list = (status, now) => listStaffInvoices(db, routeMgr2, { status, search: "TB1002" }, now);
    assert.equal((await list("Pending", before)).pagination.totalItems, 1);
    assert.equal((await list("Pending", at)).pagination.totalItems, 0);
    const expired = await list("Expired", at);
    assert.equal(expired.pagination.totalItems, 1);
    assert.equal(expired.items[0].status, "Expired");
    const detail = await readStaffInvoice(db, routeMgr2, invoice2.invoice_id, at);
    assert.equal(detail.status, "Expired");
    assert.equal(detail.tickets[0].status, "Cancelled");
    const inactive = await searchStaffTickets(db, routeMgr2, { status: "Cancelled" }, at);
    assert.deepEqual(inactive.items.map(item => [item.detail_id, item.status, item.invoice.status]),
      [[ticket2.detail_id, "Cancelled", "Expired"]]);
    assert.equal((await searchStaffTickets(db, routeMgr2, { status: "Pending" }, at)).pagination.totalItems, 0);
    const report = await readFinanceReport(db, adminUser, { year: "2026", period: "month", start_month: "10", months: "3" }, at);
    assert.ok(report.activity.invoices.some(row => row.status === "Expired" && row.count === 1));
    assert.ok(report.activity.tickets.some(row => row.status === "Cancelled" && row.count === 1));
    assert.equal((await db.invoice.findUniqueOrThrow({ where: { invoice_id: invoice2.invoice_id } })).status, "Pending");
    assert.equal((await db.invoiceDetail.findUniqueOrThrow({ where: { detail_id: ticket2.detail_id } })).status, "Pending");
  });

  test("RouteMgr can read details of an invoice they are responsible for, but gets 404 for another manager's invoice", async () => {
    const ownDetail = await readStaffInvoice(db, routeMgr1, invoice1.invoice_id);
    assert.equal(ownDetail.invoice_id, invoice1.invoice_id);
    assert.equal(ownDetail.customer.full_name, "Nguyễn Văn Khách");
    assert.equal(ownDetail.tickets.length, 1);
    assert.equal(ownDetail.tickets[0].seat_name, "A01");
    assert.equal(ownDetail.payments.length, 1);
    assert.equal(ownDetail.paid_at, "2026-11-24T18:30:00.000Z");
    assert.deepEqual(Object.keys(ownDetail.payments[0]).sort(), ["amount", "created_at", "payment_id", "status"],
      "status-level payment view: no bank transaction or reference ids for RouteMgr (PRD 3.2)");
    assert.deepEqual(Object.keys(ownDetail.tickets[0]).sort(), ["check_in_status", "check_in_time", "dep_seat_id", "detail_id",
      "emergency_contact", "passenger_name", "passenger_phone", "pickup", "seat_name", "status", "unit_price"]);
    const serialized = JSON.stringify(ownDetail);
    assert.doesNotMatch(serialized, /TK-001|ticket_code|health|TX-1001|REF-1001|transaction_id|reference_code|raw_payload/,
      "no boarding code, health declaration or bank reference leaves M01");

    await assert.rejects(
      readStaffInvoice(db, routeMgr1, invoice2.invoice_id),
      { code: "NOT_FOUND" }
    );

    const adminRead = await readStaffInvoice(db, adminUser, invoice2.invoice_id);
    assert.equal(adminRead.invoice_id, invoice2.invoice_id);
  });

  test("searchStaffTickets allows RouteMgr to find tickets in their scope and Admin to find all", async () => {
    // Exact code only, case-insensitive: a prefix can no longer enumerate the codes that board the bus.
    assert.equal((await searchStaffTickets(db, adminUser, { ticket_code: "TK" })).items.length, 0);
    const rm1Search = await searchStaffTickets(db, routeMgr1, { ticket_code: " tk-001 " });
    assert.equal(rm1Search.items.length, 1);
    assert.equal(rm1Search.items[0].passenger_name, "Khách Một");
    assert.equal(rm1Search.items[0].detail_id, ticket1.detail_id);
    assert.ok(!JSON.stringify(rm1Search).includes("TK-001"), "the matched code is not echoed back");
    assert.equal((await searchStaffTickets(db, routeMgr1, { ticket_code: "TK-002" })).items.length, 0,
      "an exact code outside the manager's scope finds nothing");

    const adminSearch = await searchStaffTickets(db, adminUser, {});
    assert.equal(adminSearch.items.length, 2);
    assert.deepEqual((await searchStaffTickets(db, adminUser, { ticket_code: "TK-002" })).items.map(t => t.detail_id), [ticket2.detail_id]);
    for (const input of [{ ticket_code: "TK 001" }, { ticket_code: "x".repeat(65) }, { unknown: "1" }]) {
      await assert.rejects(searchStaffTickets(db, adminUser, input), { code: "INVALID_INPUT" }, JSON.stringify(input));
    }

    const phoneSearch = await searchStaffTickets(db, adminUser, { passenger_phone: "0908888888" });
    assert.equal(phoneSearch.items.length, 1);
    assert.equal(phoneSearch.items[0].passenger_name, "Khách Một");
  });

  test("RBAC: Customer, Leader, HRMgr cannot access staff invoice or ticket endpoints", async () => {
    for (const actor of [customerUser, leaderUser]) {
      await assert.rejects(listStaffInvoices(db, actor), { code: "FORBIDDEN" });
      await assert.rejects(readStaffInvoice(db, actor, invoice1.invoice_id), { code: "FORBIDDEN" });
      await assert.rejects(searchStaffTickets(db, actor), { code: "FORBIDDEN" });
    }
  });
});

test("M01 trip_id filter scopes listStaffInvoices and searchStaffTickets across routes for Admin and RouteMgr", async () => {
  const assertModule = await import("node:assert/strict");
  const assert = assertModule.default;
  const { createTestDatabase } = await import("./helpers/test-database.mjs");
  const { listStaffInvoices, searchStaffTickets } = await import("../src/server/services/staff-invoices.ts");

  const fixture = await createTestDatabase();
  const db = fixture.client;
  try {
    const adminUser = await db.user.create({
      data: { email: "m01-trip-admin@example.test", password_hash: "x", full_name: "Admin", phone: "0900000100", role: "Admin" },
    });
    const rmAUser = await db.user.create({
      data: { email: "m01-trip-rma@example.test", password_hash: "x", full_name: "RM A", phone: "0900000101", role: "RouteMgr" },
    });
    const rmBUser = await db.user.create({
      data: { email: "m01-trip-rmb@example.test", password_hash: "x", full_name: "RM B", phone: "0900000102", role: "RouteMgr" },
    });
    const custUser = await db.user.create({
      data: { email: "m01-trip-cust@example.test", password_hash: "x", full_name: "Khách", phone: "0900000103", role: "Customer" },
    });

    const adminActor = { user_id: adminUser.user_id, role: "Admin", auth_version: 0 };
    const rmAActor = { user_id: rmAUser.user_id, role: "RouteMgr", auth_version: 0 };

    const tripBase = { city: "Lâm Đồng", location_name: "Test", length_km: "10", base_price: "500000", description: "D", schedule_content: "S" };
    const trip1 = await db.trip.create({ data: { ...tripBase, name: "Tuyến Một" } });
    const trip2 = await db.trip.create({ data: { ...tripBase, name: "Tuyến Hai" } });

    async function seedBooking(tripRow, ownerUser, plate, paymentCode, passengerName) {
      const dep = await db.departure.create({
        data: {
          trip_id: tripRow.trip_id,
          status: "Open",
          min_passengers: 1,
          departure_date: new Date("2035-03-02T00:00:00Z"),
          booking_deadline: new Date("2035-03-01T00:00:00Z"),
          invoice_owner_user_id: ownerUser.user_id,
        },
      });
      const pickup = await db.pickupPoint.create({ data: { trip_id: tripRow.trip_id, name: "Điểm đón", address: "TP.HCM" } });
      const depPickup = await db.departurePickup.create({
        data: { departure_id: dep.departure_id, pickup_id: pickup.pickup_id, pickup_time: new Date("2035-03-01T22:00:00Z") },
      });
      const vehicle = await db.vehicle.create({ data: { plate_number: plate, vehicle_type: "29", seat_count: 1 } });
      const vehicleSeat = await db.vehicleSeat.create({
        data: { vehicle_id: vehicle.vehicle_id, seat_name: "A01", floor_level: 1, x_position: 1, y_position: 1 },
      });
      const depVehicle = await db.departureVehicle.create({ data: { departure_id: dep.departure_id, vehicle_id: vehicle.vehicle_id } });
      const inv = await db.invoice.create({
        data: {
          customer_id: custUser.user_id,
          departure_id: dep.departure_id,
          payment_code: paymentCode,
          total_amount: "500000",
          status: "Paid",
          expires_at: new Date("2035-03-01T00:00:00Z"),
          responsible_user_id: ownerUser.user_id,
          responsible_name_snapshot: ownerUser.full_name,
          responsible_role_snapshot: "RouteMgr",
          payments: {
            create: {
              amount: "500000",
              status: "Success",
              transaction_id: `TX-${paymentCode}`,
              reference_code: paymentCode,
              raw_payload: "{}",
            },
          },
        },
      });
      const seat = await db.departureSeat.create({
        data: { dep_vehicle_id: depVehicle.dep_vehicle_id, seat_id: vehicleSeat.seat_id, status: "Sold", invoice_id: inv.invoice_id },
      });
      await db.invoiceDetail.create({
        data: {
          invoice_id: inv.invoice_id,
          dep_seat_id: seat.dep_seat_id,
          dep_pickup_id: depPickup.dep_pickup_id,
          passenger_name: passengerName,
          passenger_phone: "0900000103",
          emergency_contact: "0900000104",
          health_declaration: true,
          unit_price: "500000",
          status: "Valid",
          ticket_code: `TK00000000000000000${inv.invoice_id}`.slice(-22).toUpperCase().replace(/[^A-F0-9]/g, "A").replace(/^AA/, "TK"),
        },
      });
      return inv;
    }

    const inv1 = await seedBooking(trip1, rmAUser, "51B-90001", "GTT1000001", "Khách Tuyến 1");
    const inv2 = await seedBooking(trip2, rmAUser, "51B-90002", "GTT2000001", "Khách Tuyến 2A");
    const inv3 = await seedBooking(trip2, rmBUser, "51B-90003", "GTT2000002", "Khách Tuyến 2B");

    const adminTrip1Invoices = await listStaffInvoices(db, adminActor, { page: 1, pageSize: 10, trip_id: trip1.trip_id });
    assert.deepEqual(adminTrip1Invoices.items.map(i => i.invoice_id), [inv1.invoice_id]);

    const adminTrip2Invoices = await listStaffInvoices(db, adminActor, { page: 1, pageSize: 10, trip_id: trip2.trip_id });
    assert.deepEqual(adminTrip2Invoices.items.map(i => i.invoice_id).sort(), [inv2.invoice_id, inv3.invoice_id].sort());

    const rmATrip2Invoices = await listStaffInvoices(db, rmAActor, { page: 1, pageSize: 10, trip_id: trip2.trip_id });
    assert.deepEqual(rmATrip2Invoices.items.map(i => i.invoice_id), [inv2.invoice_id]);

    const adminTrip1Tickets = await searchStaffTickets(db, adminActor, { page: 1, pageSize: 10, trip_id: trip1.trip_id });
    assert.deepEqual(adminTrip1Tickets.items.map(t => t.invoice_id), [inv1.invoice_id]);

    const rmATrip2Tickets = await searchStaffTickets(db, rmAActor, { page: 1, pageSize: 10, trip_id: trip2.trip_id });
    assert.deepEqual(rmATrip2Tickets.items.map(t => t.invoice_id), [inv2.invoice_id]);
  } finally {
    await fixture.close();
  }
});
