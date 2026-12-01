import type { InvoiceDto } from "@/schemas/invoice";
import type { TicketDto } from "@/schemas/ticket";
import type { Page } from "@/schemas/catalog";
import { BookingClientError } from "./booking-client";

// Ticket presentation mapped from the authorized /api/account/tickets response.
export type TicketView = {
  id: number; invoiceId: number; invoiceStatus: InvoiceDto["status"]; status: InvoiceDto["tickets"][number]["status"];
  issuedCode: string | null; tripName: string; departureAt: string; passengerName: string; seatLabel: string;
  pickupName: string; pickupAddress: string; pickupAt: string; unitPrice: string; responsibleName: string | null;
};
export type PrivatePage<T> = { items: T[]; page: number; totalPages: number; totalItems: number };
export type PrivateQuery = { page: number; filter: string; query: string };
export type PrivatePageSource<T> = (query: PrivateQuery, signal: AbortSignal) => Promise<PrivatePage<T>>;

export function issuedTicketCode(ticket: Pick<TicketView, "invoiceStatus" | "status" | "issuedCode">): string | null {
  return ticket.invoiceStatus === "Paid" && ticket.status === "Valid" && ticket.issuedCode?.trim() ? ticket.issuedCode : null;
}

// Presentation guard only. Future endpoints remain responsible for actual authorization.
export function privateReadScope(status: string, user?: { user_id: number; role: string }): string | null {
  if (status !== "authenticated" || !user || !Number.isSafeInteger(user.user_id) || user.user_id < 1) return null;
  if (user.role !== "Admin" && user.role !== "Customer") return null;
  return `tickets:${user.role}:${user.user_id}`;
}

export function invoiceLookupPath(value: string): string | null {
  return /^[1-9]\d*$/.test(value) && Number(value) <= 2147483647 ? `/checkout/invoices/${value}` : null;
}

export function ticketStatusLabel(ticket: Pick<TicketView, "invoiceStatus" | "status" | "issuedCode">) {
  if (ticket.invoiceStatus === "Expired") return "Hết hạn thanh toán";
  if (ticket.invoiceStatus === "Cancelled" || ticket.status === "Cancelled") return "Vé không còn hiệu lực";
  if (ticket.invoiceStatus === "Paid" && ticket.status === "Valid") return "Vé hợp lệ";
  return ticket.invoiceStatus === "Paid" ? "Chờ phát hành vé" : "Chờ thanh toán";
}

const PAGE_SIZE = 10;
const ticketFilters = ["valid", "pending", "expired"];

// P04 reports a Pending hold past its deadline through hold_expired; the card then reads as expired, from the
// server's clock rather than the device's.
export function ticketViewFromDto(dto: TicketDto): TicketView {
  return {
    id: dto.detail_id, invoiceId: dto.invoice_id,
    invoiceStatus: dto.hold_expired && dto.invoice_status === "Pending" ? "Expired" : dto.invoice_status,
    status: dto.status, issuedCode: dto.ticket_code, tripName: dto.trip_name, departureAt: dto.departure_date,
    passengerName: dto.passenger_name, seatLabel: dto.seat_name, pickupName: dto.pickup.name,
    pickupAddress: dto.pickup.address, pickupAt: dto.pickup.pickup_time, unitPrice: dto.unit_price,
    responsibleName: dto.responsible_name_snapshot,
  };
}

export function ticketSearch(query: PrivateQuery): URLSearchParams {
  const params = new URLSearchParams({ page: String(query.page), pageSize: String(PAGE_SIZE) });
  if (ticketFilters.includes(query.filter)) params.set("status", query.filter);
  return params;
}

async function readPrivateJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { headers: { Accept: "application/json" }, cache: "no-store", signal });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new BookingClientError(response.status, body?.error?.code ?? "REQUEST_FAILED",
      body?.error?.message ?? "Không thể tải dữ liệu lúc này.");
  }
  if (!body?.data) throw new BookingClientError(502, "INVALID_RESPONSE", "Dữ liệu trả về không hợp lệ.");
  return body.data as T;
}

function toPrivatePage<D, V>(page: Page<D>, map: (item: D) => V): PrivatePage<V> {
  return { items: page.items.map(map), page: page.pagination.page, totalPages: page.pagination.totalPages,
    totalItems: page.pagination.totalItems };
}

export const customerTicketSource: PrivatePageSource<TicketView> = async (query, signal) =>
  toPrivatePage(await readPrivateJson<Page<TicketDto>>(`/api/account/tickets?${ticketSearch(query)}`, signal), ticketViewFromDto);
