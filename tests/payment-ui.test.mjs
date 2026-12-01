import assert from "node:assert/strict";
import { test } from "node:test";
import { issuedTicketCode, privateReadScope, invoiceLookupPath, ticketViewFromDto,
  ticketSearch, customerTicketSource } from "../src/lib/payment-ui.ts";
import { ticketQuerySchema } from "../src/schemas/ticket.ts";
import { BookingClientError } from "../src/lib/booking-client.ts";

test("only a Paid invoice plus a Valid ticket exposes its server-issued opaque QR payload", () => {
  const ticket = { invoiceStatus: "Paid", status: "Valid", issuedCode: " issued-code-from-server " };
  assert.equal(issuedTicketCode(ticket), " issued-code-from-server ", "encode the exact issued value, never reconstruct an ID");
  for (const invoiceStatus of ["Pending", "Expired", "Cancelled"]) assert.equal(issuedTicketCode({ ...ticket, invoiceStatus }), null);
  for (const status of ["Pending", "Cancelled"]) assert.equal(issuedTicketCode({ ...ticket, status }), null);
  for (const issuedCode of [null, "", "   "]) assert.equal(issuedTicketCode({ ...ticket, issuedCode }), null);
});

test("private list UI scopes are unavailable before auth and change when account or role changes", () => {
  assert.equal(privateReadScope("loading", { user_id: 7, role: "Customer" }), null);
  assert.equal(privateReadScope("unauthenticated", { user_id: 7, role: "Customer" }), null);
  assert.equal(privateReadScope("authenticated", { user_id: 7, role: "Customer" }), "tickets:Customer:7");
  assert.notEqual(privateReadScope("authenticated", { user_id: 8, role: "Customer" }), "tickets:Customer:7");
  assert.equal(privateReadScope("authenticated", { user_id: 7, role: "Leader" }), null);
});

test("invoice lookup only links to an existing checkout route for a canonical positive int ID", () => {
  assert.equal(invoiceLookupPath("28"), "/checkout/invoices/28");
  for (const value of ["0", "-1", "01", "1.5", "../admin", "https://bad.invalid", "2147483648", ""]) assert.equal(invoiceLookupPath(value), null);
});

// P05 data sources: map the real P04 DTOs, and send only query parameters the strict server schemas accept.
const ticketDto = { detail_id: 5, invoice_id: 3, invoice_status: "Paid", invoice_expires_at: "2035-01-01T00:15:00.000Z", hold_expired: false,
  status: "Valid", check_in_status: "Pending", ticket_code: "TK0123456789ABCDEF0123", trip_name: "Núi Bà Đen", departure_id: 9,
  departure_date: "2035-01-02T02:00:00.000Z", passenger_name: "Khách A", seat_name: "B03",
  pickup: { name: "Bến xe", address: "292 Đinh Bộ Lĩnh", pickup_time: "2035-01-01T22:30:00.000Z" }, unit_price: "500000",
  responsible_name_snapshot: "Nhân viên phụ trách" };
test("P04 tickets map to cards; a Pending hold past its deadline reads as expired from the server's verdict", () => {
  const view = ticketViewFromDto(ticketDto);
  assert.deepEqual(view, { id: 5, invoiceId: 3, invoiceStatus: "Paid", status: "Valid", issuedCode: "TK0123456789ABCDEF0123",
    tripName: "Núi Bà Đen", departureAt: "2035-01-02T02:00:00.000Z", passengerName: "Khách A", seatLabel: "B03", pickupName: "Bến xe",
    pickupAddress: "292 Đinh Bộ Lĩnh", pickupAt: "2035-01-01T22:30:00.000Z", unitPrice: "500000", responsibleName: "Nhân viên phụ trách" });
  assert.equal(issuedTicketCode(view), "TK0123456789ABCDEF0123");
  const stale = ticketViewFromDto({ ...ticketDto, invoice_status: "Pending", hold_expired: true, status: "Pending", ticket_code: null });
  assert.equal(stale.invoiceStatus, "Expired");
  assert.equal(issuedTicketCode(stale), null);
  const live = ticketViewFromDto({ ...ticketDto, invoice_status: "Pending", hold_expired: false, status: "Pending", ticket_code: null });
  assert.equal(live.invoiceStatus, "Pending");
});

test("UI query parameters are exactly what the strict P04 schemas accept", () => {
  for (const filter of ["all", "valid", "pending", "expired", "bogus"]) {
    const params = Object.fromEntries(ticketSearch({ page: 2, filter, query: "" }));
    assert.ok(ticketQuerySchema.safeParse(params).success, filter);
    assert.equal(params.status, ["valid", "pending", "expired"].includes(filter) ? filter : undefined);
  }
});

test("data sources read the private APIs without caching and keep HTTP failures distinguishable", async () => {
  const original = globalThis.fetch;
  const calls = [];
  const reply = (status, body) => async (url, init) => { calls.push({ url, init }); return new Response(JSON.stringify(body), { status }); };
  try {
    globalThis.fetch = reply(200, { data: { items: [ticketDto], pagination: { page: 1, pageSize: 10, totalItems: 1, totalPages: 1 } } });
    const tickets = await customerTicketSource({ page: 1, filter: "valid", query: "" }, new AbortController().signal);
    assert.equal(calls.at(-1).url, "/api/account/tickets?page=1&pageSize=10&status=valid");
    assert.equal(calls.at(-1).init.cache, "no-store");
    assert.deepEqual([tickets.page, tickets.totalPages, tickets.totalItems, tickets.items[0].id], [1, 1, 1, 5]);

    globalThis.fetch = reply(401, { error: { code: "UNAUTHENTICATED", message: "Vui lòng đăng nhập lại." } });
    await assert.rejects(customerTicketSource({ page: 1, filter: "all", query: "" }, new AbortController().signal),
      (error) => error instanceof BookingClientError && error.status === 401);
    globalThis.fetch = reply(200, { nothing: true });
    await assert.rejects(customerTicketSource({ page: 1, filter: "all", query: "" }, new AbortController().signal),
      (error) => error instanceof BookingClientError && error.status === 502);
  } finally { globalThis.fetch = original; }
});
