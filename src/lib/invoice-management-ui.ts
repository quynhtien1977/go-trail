import type { Page, TripSummaryDto } from "@/schemas/catalog";
import type { CustomerDetailDto, CustomerSummaryDto } from "@/schemas/customer";
import type { InvoiceDto } from "@/schemas/invoice";
import type {
  StaffInvoiceDetailDto,
  StaffInvoiceSummaryDto,
  StaffTicketSearchResultDto,
} from "@/schemas/staff-invoice";
import { BookingClientError } from "./booking-client";

export type ManagedInvoiceStatus = InvoiceDto["status"];
export type ManagedTicketStatus = InvoiceDto["tickets"][number]["status"];
export type ManagedCheckInStatus = "Pending" | "CheckedIn" | "Absent";

export type ManagedTicketView = {
  detailId: number;
  invoiceId: number;
  paymentCode: string | null;
  invoiceStatus: ManagedInvoiceStatus;
  departureId: number;
  tripName: string;
  departureAt: string;
  customerId: number | null;
  customerName: string;
  passengerName: string;
  passengerPhone?: string | null;
  seatName: string;
  pickupName?: string | null;
  pickupAddress?: string | null;
  pickupAt?: string | null;
  unitPrice?: string | null;
  status: ManagedTicketStatus;
  checkInStatus: ManagedCheckInStatus;
  checkInTime?: string | null;
  responsibleNameSnapshot: string | null;
  responsibleRoleSnapshot: string | null;
};

export type ManagedInvoicePayment = {
  paymentId: number;
  amount: string;
  status: "Success" | "NeedsReview";
  createdAt: string;
};

export type ManagedInvoiceView = {
  invoiceId: number;
  paymentCode: string | null;
  departureId: number;
  tripName: string;
  departureAt: string;
  customerId: number | null;
  customerName: string;
  customerEmail?: string | null;
  customerPhone?: string | null;
  status: ManagedInvoiceStatus;
  totalAmount: string;
  fareBreakdown?: import("@/schemas/fare").FareBreakdown;
  createdAt: string;
  paidAt?: string | null;
  expiresAt: string;
  responsibleNameSnapshot: string | null;
  responsibleRoleSnapshot: string | null;
  ticketCount?: number;
  payments?: ManagedInvoicePayment[];
  tickets: {
    detailId: number;
    seatName: string;
    passengerName: string;
    pickupName?: string | null;
    pickupAddress?: string | null;
    pickupAt?: string | null;
    unitPrice?: string | null;
    status: ManagedTicketStatus;
    checkInStatus: ManagedCheckInStatus;
    checkInTime?: string | null;
  }[];
};

export type ResponsibleStaffOption = {
  userId: number;
  fullName: string;
};

export type TripFilterOption = {
  tripId: number;
  tripName: string;
  isActive: boolean;
};

export type DepartureFilterOption = {
  departureId: number;
  tripName: string;
  departureAt: string;
};

export type InvoiceManagementQuery = {
  page: number;
  q: string;
  invoiceStatus: "all" | ManagedInvoiceStatus;
  ticketStatus: "all" | ManagedTicketStatus;
  checkInStatus: "all" | ManagedCheckInStatus;
  tripId?: number | null;
  departureId: number | null;
  responsibleUserId: number | null;
  fromDate?: string | null;
  toDate?: string | null;
};

export type InvoiceManagementPageResult = {
  invoices: ManagedInvoiceView[];
  tickets: ManagedTicketView[];
  departures: DepartureFilterOption[];
  responsibleStaffOptions: ResponsibleStaffOption[];
  page: number;
  invoiceTotalPages: number;
  ticketTotalPages: number;
  totalInvoices: number;
  totalTickets: number;
};

export type InvoiceManagementSource = {
  readManagementPage: (
    query: InvoiceManagementQuery,
    signal: AbortSignal,
  ) => Promise<InvoiceManagementPageResult>;
  readInvoiceDetail?: (
    invoiceId: number,
    signal: AbortSignal,
  ) => Promise<ManagedInvoiceView>;
};

export type InvoiceManagementCapabilities = {
  canAccessWorkspace: boolean;
  canFilterByResponsibleStaff: boolean;
  canReadAllInvoices: boolean;
  scopeLabel: string;
};

export function invoiceManagementCapabilities(role?: string | null): InvoiceManagementCapabilities {
  if (role === "Admin") {
    return {
      canAccessWorkspace: true,
      canFilterByResponsibleStaff: true,
      canReadAllInvoices: true,
      scopeLabel: "Toàn bộ hóa đơn và vé trên hệ thống (cho phép lọc theo nhân viên phụ trách)",
    };
  }
  if (role === "RouteMgr") {
    return {
      canAccessWorkspace: true,
      canFilterByResponsibleStaff: false,
      canReadAllInvoices: false,
      scopeLabel: "Chỉ các hóa đơn và vé thuộc các chuyến do bạn đứng tên phụ trách",
    };
  }
  return {
    canAccessWorkspace: false,
    canFilterByResponsibleStaff: false,
    canReadAllInvoices: false,
    scopeLabel: "Không có quyền truy cập phân hệ quản lý hóa đơn và vé",
  };
}

export function invoiceManagementReadScope(
  status: string,
  user?: { user_id: number; role: string } | null,
): string | null {
  if (
    status !== "authenticated" ||
    !user ||
    !Number.isSafeInteger(user.user_id) ||
    user.user_id < 1
  ) {
    return null;
  }
  if (user.role !== "Admin" && user.role !== "RouteMgr") {
    return null;
  }
  return `staff-invoices:${user.role}:${user.user_id}`;
}

export function clampPageNumber(requestedPage: number, totalPages: number): number {
  const maxPage = Math.max(1, Number.isSafeInteger(totalPages) ? totalPages : 1);
  if (!Number.isSafeInteger(requestedPage) || requestedPage < 1) return 1;
  return Math.min(requestedPage, maxPage);
}

function normalizeIsoCalendarDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const parsed = new Date(`${trimmed}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) || !parsed.toISOString().startsWith(trimmed) ? null : trimmed;
}

export function normalizeInvoiceManagementQuery(
  raw: Partial<InvoiceManagementQuery>,
  role?: string | null,
): InvoiceManagementQuery {
  const page = Number.isSafeInteger(raw.page) && (raw.page ?? 0) >= 1 ? raw.page! : 1;
  const q = String(raw.q ?? "").trim().slice(0, 100);
  const invoiceStatus =
    raw.invoiceStatus && ["Pending", "Paid", "Expired", "Cancelled"].includes(raw.invoiceStatus)
      ? raw.invoiceStatus
      : "all";
  const ticketStatus =
    raw.ticketStatus && ["Pending", "Valid", "Cancelled"].includes(raw.ticketStatus)
      ? raw.ticketStatus
      : "all";
  const checkInStatus =
    raw.checkInStatus && ["Pending", "CheckedIn", "Absent"].includes(raw.checkInStatus)
      ? raw.checkInStatus
      : "all";
  const tripId =
    typeof raw.tripId === "number" &&
    Number.isSafeInteger(raw.tripId) &&
    raw.tripId >= 1
      ? raw.tripId
      : null;

  const departureId =
    typeof raw.departureId === "number" &&
    Number.isSafeInteger(raw.departureId) &&
    raw.departureId >= 1
      ? raw.departureId
      : null;

  const canFilterByStaff = role === "Admin";
  const responsibleUserId =
    canFilterByStaff &&
    typeof raw.responsibleUserId === "number" &&
    Number.isSafeInteger(raw.responsibleUserId) &&
    raw.responsibleUserId >= 1
      ? raw.responsibleUserId
      : null;

  const fromDate = normalizeIsoCalendarDate(raw.fromDate);
  let toDate = normalizeIsoCalendarDate(raw.toDate);
  if (fromDate && toDate && fromDate > toDate) {
    toDate = fromDate;
  }

  return {
    page,
    q,
    invoiceStatus,
    ticketStatus,
    checkInStatus,
    tripId,
    departureId,
    responsibleUserId,
    fromDate,
    toDate,
  };
}

export function formatResponsibleStaffSnapshot(invoice: {
  responsibleNameSnapshot: string | null | undefined;
  responsibleRoleSnapshot: string | null | undefined;
}): {
  nameLabel: string;
  roleLabel: string | null;
  attributionNote: string;
} {
  const name = invoice.responsibleNameSnapshot?.trim();
  const role = invoice.responsibleRoleSnapshot?.trim();
  const attributionNote =
    "Thông tin nhân viên phụ trách được ghi nhận cố định tại thời điểm tạo hóa đơn theo phân công chuyến; không đồng nghĩa nhân viên này đã kiểm duyệt tiền thủ công.";

  if (!name) {
    return {
      nameLabel: "Chưa ghi nhận nhân viên phụ trách (dữ liệu lịch sử)",
      roleLabel: null,
      attributionNote,
    };
  }

  const roleLabel =
    role === "RouteMgr"
      ? "Quản lý tuyến"
      : role
        ? role
        : null;

  return {
    nameLabel: name,
    roleLabel,
    attributionNote,
  };
}

export type StatusBadgeTone = "success" | "warning" | "neutral" | "danger";

export function describeInvoicePaymentAndCheckIn(input: {
  invoiceStatus: ManagedInvoiceStatus;
  ticketStatus: ManagedTicketStatus;
  checkInStatus: ManagedCheckInStatus;
}): {
  invoiceStatusLabel: string;
  invoiceStatusTone: StatusBadgeTone;
  ticketStatusLabel: string;
  ticketStatusTone: StatusBadgeTone;
  checkInApplicable: boolean;
  checkInStatusLabel: string;
  checkInStatusTone: StatusBadgeTone;
} {
  const invoiceMap: Record<ManagedInvoiceStatus, { label: string; tone: StatusBadgeTone }> = {
    Paid: { label: "Đã thanh toán", tone: "success" },
    Pending: { label: "Chờ thanh toán", tone: "warning" },
    Expired: { label: "Hết hạn giữ ghế", tone: "neutral" },
    Cancelled: { label: "Đã hủy · Dữ liệu cũ", tone: "danger" },
  };

  let ticketInfo: { label: string; tone: StatusBadgeTone };
  if (input.ticketStatus === "Valid") {
    ticketInfo = { label: "Vé hợp lệ", tone: "success" };
  } else if (input.invoiceStatus === "Expired") {
    ticketInfo = { label: "Không còn hiệu lực do hết hạn giữ ghế", tone: "neutral" };
  } else if (input.ticketStatus === "Pending") {
    ticketInfo =
      input.invoiceStatus === "Paid"
        ? { label: "Chờ phát hành vé", tone: "warning" }
        : { label: "Giữ ghế · chờ thanh toán", tone: "warning" };
  } else {
    ticketInfo = { label: "Không còn hiệu lực", tone: "neutral" };
  }

  const checkInApplicable = input.invoiceStatus === "Paid" && input.ticketStatus === "Valid";
  const checkInMap: Record<ManagedCheckInStatus, { label: string; tone: StatusBadgeTone }> = {
    CheckedIn: { label: "Đã lên xe", tone: "success" },
    Pending: { label: "Chưa lên xe", tone: "neutral" },
    Absent: { label: "Vắng mặt", tone: "danger" },
  };

  const inv = invoiceMap[input.invoiceStatus];
  const chk = checkInApplicable
    ? checkInMap[input.checkInStatus]
    : { label: "Không áp dụng", tone: "neutral" as StatusBadgeTone };

  return {
    invoiceStatusLabel: inv.label,
    invoiceStatusTone: inv.tone,
    ticketStatusLabel: ticketInfo.label,
    ticketStatusTone: ticketInfo.tone,
    checkInApplicable,
    checkInStatusLabel: chk.label,
    checkInStatusTone: chk.tone,
  };
}

export function summarizeInvoicePayments(
  invoice: Pick<ManagedInvoiceView, "status" | "totalAmount" | "payments" | "paidAt">,
): {
  ticketAmount: string;
  paidAt: string | null;
  receivedAmount: string | null;
  needsReviewCount: number;
  needsReviewAmount: string | null;
  needsReviewPayments: ManagedInvoicePayment[];
} {
  const hasPayments = invoice.payments !== undefined;
  const payments = invoice.payments ?? [];
  const successPayments = payments
    .filter((payment) => payment.status === "Success")
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const needsReviewPayments = payments
    .filter((payment) => payment.status === "NeedsReview")
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const zero = BigInt(0);
  const sumAmounts = (rows: readonly ManagedInvoicePayment[]) =>
    rows.reduce<bigint>((total, item) => total + BigInt(item.amount), zero).toString();

  const resolvedPaidAt = invoice.status === "Paid"
    ? (hasPayments ? (successPayments[0]?.createdAt ?? null) : (invoice.paidAt ?? null))
    : null;

  return {
    ticketAmount: invoice.totalAmount,
    paidAt: resolvedPaidAt,
    receivedAmount: successPayments.length > 0 ? sumAmounts(successPayments) : null,
    needsReviewCount: needsReviewPayments.length,
    needsReviewAmount: needsReviewPayments.length > 0 ? sumAmounts(needsReviewPayments) : null,
    needsReviewPayments,
  };
}

export function mapCustomerDetailToManagedInvoices(
  detail: CustomerDetailDto,
): ManagedInvoiceView[] {
  return detail.bookings.map((booking) => ({
    invoiceId: booking.invoice_id,
    paymentCode: null,
    departureId: booking.departure_id,
    tripName: booking.trip_name,
    departureAt: booking.departure_date,
    customerId: detail.customer.user_id,
    customerName: detail.customer.full_name,
    customerEmail: detail.customer.email,
    customerPhone: detail.customer.phone,
    status: booking.status,
    totalAmount: booking.total_amount,
    createdAt: booking.created_at,
    paidAt: booking.paid_at ?? null,
    expiresAt: booking.expires_at,
    responsibleNameSnapshot: booking.responsible_name_snapshot,
    responsibleRoleSnapshot: booking.responsible_role_snapshot,
    ticketCount: booking.tickets.length,
    tickets: booking.tickets.map((ticket) => ({
      detailId: ticket.detail_id,
      seatName: ticket.seat_name,
      passengerName: ticket.passenger_name,
      pickupName: null,
      pickupAddress: null,
      pickupAt: null,
      unitPrice: null,
      status: ticket.status,
      checkInStatus: ticket.check_in_status,
      checkInTime: null,
    })),
  }));
}

async function readStaffJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    cache: "no-store",
    signal,
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new BookingClientError(
      response.status,
      body?.error?.code ?? "REQUEST_FAILED",
      body?.error?.message ?? "Không thể tải dữ liệu lúc này.",
    );
  }
  if (!body?.data) {
    throw new BookingClientError(502, "INVALID_RESPONSE", "Dữ liệu trả về không hợp lệ.");
  }
  return body.data as T;
}

export function fetchStaffCustomersPage(
  params: { page: number; q?: string; status?: "Active" | "Locked" },
  signal: AbortSignal,
): Promise<Page<CustomerSummaryDto>> {
  const search = new URLSearchParams({
    page: String(params.page),
    pageSize: "10",
  });
  if (params.q?.trim()) search.set("q", params.q.trim());
  if (params.status) search.set("status", params.status);
  return readStaffJson<Page<CustomerSummaryDto>>(
    `/api/staff/customers?${search.toString()}`,
    signal,
  );
}

export function fetchStaffCustomerDetail(
  customerId: number,
  signal: AbortSignal,
): Promise<CustomerDetailDto> {
  return readStaffJson<CustomerDetailDto>(`/api/staff/customers/${customerId}`, signal);
}

export async function fetchStaffTripOptions(signal?: AbortSignal): Promise<TripFilterOption[]> {
  const options = new Map<number, TripFilterOption>();
  for (let page = 1; ; page++) {
    const params = new URLSearchParams({
      view: "options",
      page: String(page),
      pageSize: "50",
    });
    const result = await readStaffJson<Page<TripSummaryDto>>(`/api/staff/trips?${params}`, signal);
    for (const trip of result.items) {
      options.set(trip.trip_id, {
        tripId: trip.trip_id,
        tripName: trip.name,
        isActive: trip.is_active,
      });
    }
    if (page >= result.pagination.totalPages || !result.items.length) {
      return [...options.values()].sort((a, b) => a.tripName.localeCompare(b.tripName, "vi"));
    }
  }
}

const STAFF_MANAGEMENT_PAGE_SIZE = 10;
const FULL_TICKET_CODE_PATTERN = /^TK[0-9A-Fa-f]{20}$/i;

/**
 * Builds strict query parameters for GET /api/staff/invoices, omitting empty/unselected filters
 * because the API rejects empty or unknown query parameters with HTTP 422.
 */
export function buildStaffInvoiceSearchParams(query: InvoiceManagementQuery): URLSearchParams {
  const params = new URLSearchParams({
    page: String(clampPageNumber(query.page, Number.MAX_SAFE_INTEGER)),
    pageSize: String(STAFF_MANAGEMENT_PAGE_SIZE),
  });
  if (query.invoiceStatus !== "all") params.set("status", query.invoiceStatus);
  if (query.tripId != null) params.set("trip_id", String(query.tripId));
  if (query.departureId !== null) params.set("departure_id", String(query.departureId));
  if (query.responsibleUserId !== null) {
    params.set("responsible_user_id", String(query.responsibleUserId));
  }
  const fromDate = normalizeIsoCalendarDate(query.fromDate);
  const toDate = normalizeIsoCalendarDate(query.toDate);
  if (fromDate) params.set("from_date", `${fromDate}T00:00:00+07:00`);
  if (toDate) params.set("to_date", `${toDate}T23:59:59.999+07:00`);
  const term = query.q.trim();
  if (term) params.set("search", term);
  return params;
}

/**
 * Builds strict query parameters for GET /api/staff/tickets, routing the search keyword to
 * exact full ticket code, phone digits, or passenger name without leaking partial ticket codes.
 */
export function buildStaffTicketSearchParams(query: InvoiceManagementQuery): URLSearchParams {
  const params = new URLSearchParams({
    page: String(clampPageNumber(query.page, Number.MAX_SAFE_INTEGER)),
    pageSize: String(STAFF_MANAGEMENT_PAGE_SIZE),
  });
  if (query.ticketStatus !== "all") params.set("status", query.ticketStatus);
  if (query.checkInStatus !== "all") params.set("check_in_status", query.checkInStatus);
  if (query.tripId != null) params.set("trip_id", String(query.tripId));
  if (query.departureId !== null) params.set("departure_id", String(query.departureId));
  const term = query.q.trim();
  if (term) {
    if (FULL_TICKET_CODE_PATTERN.test(term)) params.set("ticket_code", term);
    else if (/^\d+$/.test(term)) params.set("passenger_phone", term);
    else params.set("passenger_name", term);
  }
  return params;
}

function mapStaffInvoiceBase(dto: StaffInvoiceSummaryDto): Omit<ManagedInvoiceView, "tickets"> {
  return {
    invoiceId: dto.invoice_id,
    paymentCode: dto.payment_code,
    departureId: dto.departure.departure_id,
    tripName: dto.departure.trip_name,
    departureAt: dto.departure.departure_date,
    customerId: dto.customer.user_id,
    customerName: dto.customer.full_name,
    customerEmail: null,
    customerPhone: dto.customer.phone,
    status: dto.status,
    totalAmount: dto.total_amount,
    createdAt: dto.created_at,
    paidAt: dto.paid_at ?? null,
    expiresAt: dto.expires_at,
    responsibleNameSnapshot: dto.responsible_name_snapshot,
    responsibleRoleSnapshot: dto.responsible_role_snapshot,
    ticketCount: dto.ticket_count,
  };
}

/** Maps a staff invoice list DTO without fabricating tickets (loaded lazily per dialog open). */
export function mapStaffInvoiceSummaryToView(dto: StaffInvoiceSummaryDto): ManagedInvoiceView {
  return {
    ...mapStaffInvoiceBase(dto),
    tickets: [],
  };
}

/** Maps a staff invoice detail DTO including per-ticket status, check-in status, pickup point, and payments. */
export function mapStaffInvoiceDetailToView(dto: StaffInvoiceDetailDto): ManagedInvoiceView {
  const base = mapStaffInvoiceBase(dto);
  const earliestSuccess = dto.payments
    .filter((payment) => payment.status === "Success")
    .sort((a, b) => a.created_at.localeCompare(b.created_at))[0]?.created_at ?? null;
  return {
    ...base,
    customerId: dto.customer_profile_available === false ? null : base.customerId,
    paidAt: dto.status === "Paid" ? (base.paidAt ?? earliestSuccess) : null,
    ...(dto.fare_breakdown ? { fareBreakdown: dto.fare_breakdown } : {}),
    ticketCount: dto.tickets.length,
    payments: dto.payments.map((payment) => ({
      paymentId: payment.payment_id,
      amount: payment.amount,
      status: payment.status,
      createdAt: payment.created_at,
    })),
    tickets: dto.tickets.map((ticket) => ({
      detailId: ticket.detail_id,
      seatName: ticket.seat_name,
      passengerName: ticket.passenger_name,
      pickupName: ticket.pickup.name,
      pickupAddress: ticket.pickup.address,
      pickupAt: ticket.pickup.pickup_time,
      unitPrice: ticket.unit_price,
      status: ticket.status,
      checkInStatus: ticket.check_in_status,
      checkInTime: ticket.check_in_time,
    })),
  };
}

/** Maps a staff ticket search DTO without inventing missing customer, pickup, or role fields. */
export function mapStaffTicketToView(dto: StaffTicketSearchResultDto): ManagedTicketView {
  return {
    detailId: dto.detail_id,
    invoiceId: dto.invoice_id,
    paymentCode: dto.invoice.payment_code,
    invoiceStatus: dto.invoice.status,
    departureId: dto.departure.departure_id,
    tripName: dto.departure.trip_name,
    departureAt: dto.departure.departure_date,
    customerId: null,
    customerName: "—",
    passengerName: dto.passenger_name,
    passengerPhone: dto.passenger_phone,
    seatName: dto.seat_name,
    pickupName: null,
    pickupAddress: null,
    pickupAt: null,
    unitPrice: dto.unit_price,
    status: dto.status,
    checkInStatus: dto.check_in_status,
    checkInTime: dto.check_in_time,
    responsibleNameSnapshot: dto.invoice.responsible_name_snapshot,
    responsibleRoleSnapshot: null,
  };
}

/** Combines paginated M01 invoice and ticket responses into the M02 workspace presentation payload. */
export function mapStaffManagementPage(
  query: InvoiceManagementQuery,
  invoicesPage: Page<StaffInvoiceSummaryDto>,
  ticketsPage: Page<StaffTicketSearchResultDto>,
): InvoiceManagementPageResult {
  const invoices = invoicesPage.items.map(mapStaffInvoiceSummaryToView);
  const tickets = ticketsPage.items.map(mapStaffTicketToView);

  const departures: DepartureFilterOption[] = [];
  const seenDepartures = new Set<number>();
  for (const invoice of invoices) {
    if (seenDepartures.has(invoice.departureId)) continue;
    seenDepartures.add(invoice.departureId);
    departures.push({
      departureId: invoice.departureId,
      tripName: invoice.tripName,
      departureAt: invoice.departureAt,
    });
  }

  return {
    invoices,
    tickets,
    departures,
    responsibleStaffOptions: [],
    page: clampPageNumber(query.page, Number.MAX_SAFE_INTEGER),
    invoiceTotalPages: invoicesPage.pagination.totalPages,
    ticketTotalPages: ticketsPage.pagination.totalPages,
    totalInvoices: invoicesPage.pagination.totalItems,
    totalTickets: ticketsPage.pagination.totalItems,
  };
}

/** M01-backed data source for /staff/invoices. Does not list responsible user IDs or ticket codes. */
export const staffInvoiceSource: InvoiceManagementSource = {
  async readManagementPage(query, signal) {
    const invoiceParams = buildStaffInvoiceSearchParams(query);
    const ticketParams = buildStaffTicketSearchParams(query);
    const [invoicesPage, ticketsPage] = await Promise.all([
      readStaffJson<Page<StaffInvoiceSummaryDto>>(
        `/api/staff/invoices?${invoiceParams.toString()}`,
        signal,
      ),
      readStaffJson<Page<StaffTicketSearchResultDto>>(
        `/api/staff/tickets?${ticketParams.toString()}`,
        signal,
      ),
    ]);
    return mapStaffManagementPage(query, invoicesPage, ticketsPage);
  },
  async readInvoiceDetail(invoiceId, signal) {
    const detail = await readStaffJson<StaffInvoiceDetailDto>(
      `/api/staff/invoices/${invoiceId}`,
      signal,
    );
    return mapStaffInvoiceDetailToView(detail);
  },
};
