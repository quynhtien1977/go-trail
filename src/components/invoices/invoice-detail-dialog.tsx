"use client";

import { Printer } from "lucide-react";
import { alignedColumnHeaderClass, alignedPaneHeaderClass, DetailPaneShell } from "@/components/ui/master-detail-split";
import { useEffect, useId, useRef } from "react";
import { formatVnd } from "@/lib/catalog-client";
import { cn } from "@/lib/utils";
import { formatVietnamTimestamp } from "@/lib/vietnam-time";
import {
  describeInvoicePaymentAndCheckIn,
  formatResponsibleStaffSnapshot,
  summarizeInvoicePayments,
  type ManagedCheckInStatus,
  type ManagedInvoiceStatus,
  type ManagedInvoiceView,
  type ManagedTicketStatus,
  type StatusBadgeTone,
} from "@/lib/invoice-management-ui";

const focusBlue = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2458A6]";

function toneClass(tone: StatusBadgeTone): string {
  switch (tone) {
    case "success":
      return "bg-[#E8F5E9] text-[#186734]";
    case "warning":
      return "bg-[#FFF8E1] text-[#8A5A00]";
    case "danger":
      return "bg-[#FFEBEE] text-[#C62828]";
    case "neutral":
    default:
      return "bg-[#F5F5F5] text-[#616161]";
  }
}

export function StatusPill({
  label,
  tone,
  wrap = false,
}: {
  label: string;
  tone: StatusBadgeTone;
  wrap?: boolean;
}) {
  return (
    <span
      className={`inline-block max-w-full rounded px-2 py-1 text-xs font-semibold ${wrap ? "whitespace-normal" : "whitespace-nowrap"} ${toneClass(
        tone,
      )}`}
    >
      {label}
    </span>
  );
}

export function InvoiceStatusBadge({
  status,
  wrap = false,
}: {
  status: ManagedInvoiceStatus;
  wrap?: boolean;
}) {
  const desc = describeInvoicePaymentAndCheckIn({
    invoiceStatus: status,
    ticketStatus: "Pending",
    checkInStatus: "Pending",
  });
  return <StatusPill label={desc.invoiceStatusLabel} tone={desc.invoiceStatusTone} wrap={wrap} />;
}

export function TicketStatusBadge({
  status,
  invoiceStatus = status === "Valid" ? "Paid" : status === "Pending" ? "Pending" : "Cancelled",
}: {
  status: ManagedTicketStatus;
  invoiceStatus?: ManagedInvoiceStatus;
}) {
  const desc = describeInvoicePaymentAndCheckIn({
    invoiceStatus,
    ticketStatus: status,
    checkInStatus: "Pending",
  });
  return <StatusPill label={desc.ticketStatusLabel} tone={desc.ticketStatusTone} wrap />;
}

export function CheckInStatusBadge({
  status,
  ticketStatus = "Valid",
  invoiceStatus = "Paid",
}: {
  status: ManagedCheckInStatus;
  ticketStatus?: ManagedTicketStatus;
  invoiceStatus?: ManagedInvoiceStatus;
}) {
  const desc = describeInvoicePaymentAndCheckIn({
    invoiceStatus,
    ticketStatus,
    checkInStatus: status,
  });
  if (!desc.checkInApplicable) {
    return <span className="text-xs text-[#3D4E66]">{desc.checkInStatusLabel}</span>;
  }
  return <StatusPill label={desc.checkInStatusLabel} tone={desc.checkInStatusTone} />;
}

export function InvoiceDetailPanel({
  invoiceId,
  invoice,
  loading = false,
  error = null,
  onRetry,
  onClose,
  onSelectDeparture,
  onSelectCustomer,
}: {
  invoiceId: number;
  invoice: ManagedInvoiceView | null;
  loading?: boolean;
  error?: string | null;
  onRetry: () => void;
  onClose: () => void;
  onSelectDeparture: (departureId: number) => void;
  onSelectCustomer: (customerId: number, customerName: string) => void;
}) {
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: window.matchMedia("(min-width: 80rem)").matches });
  }, []);
  const ticketCount = invoice && !loading && !error ? invoice.ticketCount ?? invoice.tickets.length : null;

  return (
    <DetailPaneShell
      headingId={headingId}
      headingRef={heading}
      headerClassName={alignedPaneHeaderClass}
      title={`Hóa đơn #${invoiceId}`}
      subtitle={
        (invoice?.paymentCode || ticketCount !== null) && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {invoice?.paymentCode && <span className="wrap-anywhere font-mono">{invoice.paymentCode}</span>}
            {ticketCount !== null && <span className="font-semibold tabular-nums text-[#1A4280]">{ticketCount} vé</span>}
          </div>
        )
      }
      onClose={onClose}
      actions={
        invoice && !loading && !error ? (
          <button
            type="button"
            onClick={() => window.print()}
            className={`inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-[6px] border border-[#D8E2EF] bg-white px-3 text-sm font-semibold text-[#263449] transition-colors hover:bg-[#F3F6FB] ${focusBlue}`}
          >
            <Printer aria-hidden="true" className="size-4 text-[#2458A6]" /> In phiếu
          </button>
        ) : undefined
      }
      leadingContent={
        <section aria-label="Chi tiết vé" className="px-3 pt-4 sm:px-4 xl:px-0 xl:pt-0 print:px-0">
          <h3 className="mb-3 text-base font-bold text-[#263449] xl:sr-only">Danh sách vé</h3>
          {loading ? (
            <p role="status" className="rounded-[8px] border border-[#D8E2EF] bg-[#F3F6FB] p-4 text-sm text-[#3D4E66] xl:m-4">
              Đang tải danh sách vé và điểm đón…
            </p>
          ) : error || !invoice ? (
            <div role="alert" className="space-y-2 rounded-[8px] border border-[#D8E2EF] bg-white p-4 text-sm xl:m-4">
              <p className="font-semibold text-[#C62828]">{error ?? "Không thể tải chi tiết hóa đơn lúc này."}</p>
              <button type="button" onClick={onRetry} className={`font-semibold text-[#2458A6] underline ${focusBlue}`}>
                Thử tải lại
              </button>
            </div>
          ) : (
            <div className="@container overflow-hidden rounded-[8px] border border-[#D8E2EF] bg-white xl:rounded-none xl:border-x-0 xl:border-t-0">
              {invoice.tickets.length ? (
                <InvoiceTickets
                  tickets={invoice.tickets}
                  invoiceStatus={invoice.status}
                  originalUnitPrice={invoice.fareBreakdown?.original_unit_price}
                  hasRouteDiscount={Boolean(
                    invoice.fareBreakdown && invoice.fareBreakdown.departure_discount !== "0",
                  )}
                />
              ) : (
                <p className="bg-[#F3F6FB] px-3 py-4 text-sm text-[#3D4E66] sm:px-4">Hóa đơn này chưa có vé.</p>
              )}
              <InvoicePaymentLedger invoice={invoice} />
            </div>
          )}
        </section>
      }
    >
      {invoice && !loading && !error && (
        <InvoiceSummary invoice={invoice} onSelectCustomer={onSelectCustomer} onSelectDeparture={onSelectDeparture} />
      )}
    </DetailPaneShell>
  );
}

type InvoiceTicket = ManagedInvoiceView["tickets"][number];

function TicketPickup({ ticket }: { ticket: InvoiceTicket }) {
  return (
    <div className="min-w-0 wrap-anywhere text-xs leading-5 text-[#3D4E66]">
      <p className="font-semibold text-[#263449]">{ticket.pickupName || "Chưa có thông tin điểm đón"}</p>
      {ticket.pickupAddress && <p>{ticket.pickupAddress}</p>}
      {ticket.pickupAt && (
        <p className="tabular-nums">Đón lúc: {formatVietnamTimestamp(ticket.pickupAt)}</p>
      )}
    </div>
  );
}

function parseBigIntSafe(value?: string | null): bigint | null {
  if (!value || !/^(0|[1-9]\d{0,15})$/.test(value)) return null;
  return BigInt(value);
}

function InvoiceTickets({
  tickets,
  invoiceStatus,
  originalUnitPrice,
  hasRouteDiscount = false,
}: {
  tickets: InvoiceTicket[];
  invoiceStatus: ManagedInvoiceStatus;
  originalUnitPrice?: string | null;
  hasRouteDiscount?: boolean;
}) {
  const parsedOriginal = hasRouteDiscount ? parseBigIntSafe(originalUnitPrice) : null;

  return (
    <table role="table" aria-label="Vé trong hóa đơn" className="block w-full table-fixed border-separate border-spacing-0 text-left text-sm @sm:table">
      <thead role="rowgroup" className="sr-only @sm:not-sr-only @sm:table-header-group">
        <tr role="row" className={cn("bg-[#1A4280] text-xs font-semibold text-white [&>th]:border-b [&>th]:border-[#163669] [&>th]:py-2.5", alignedColumnHeaderClass)}>
          <th role="columnheader" scope="col" className="w-[23%] rounded-tl-[7px] pl-3 pr-2 sm:pl-4 xl:rounded-none">Ghế · Hành khách</th>
          <th role="columnheader" scope="col" className="w-[33%] px-2.5">Điểm đón</th>
          <th role="columnheader" scope="col" className="w-[23%] px-2.5">Vé và lên xe</th>
          <th role="columnheader" scope="col" className="w-[21%] rounded-tr-[7px] pl-2.5 pr-3 text-right sm:pr-4 xl:rounded-none" title="Đơn giá mỗi ghế sau ưu đãi tuyến (nếu có)">Giá/ghế</th>
        </tr>
      </thead>
      <tbody role="rowgroup" className="block @sm:table-row-group">
        {tickets.map(ticket => {
          const checkInApplicable = invoiceStatus === "Paid" && ticket.status === "Valid";
          const parsedUnit = parseBigIntSafe(ticket.unitPrice);
          const showStrikethrough = Boolean(
            parsedOriginal !== null && parsedUnit !== null && parsedOriginal > parsedUnit,
          );
          return (
            <tr
              key={ticket.detailId}
              role="row"
              className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-2 bg-white px-3 py-3 even:bg-[#F7FAFE] not-last:border-b not-last:border-[#E8EEF8] sm:px-4 @sm:table-row @sm:[&>td]:py-2.5 @sm:not-last:[&>td]:border-b @sm:not-last:[&>td]:border-[#E8EEF8] print:break-inside-avoid"
            >
              <td role="cell" className="col-start-1 row-start-1 min-w-0 wrap-anywhere align-top @sm:pl-3 @sm:pr-2 sm:@sm:pl-4">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 @sm:flex-col @sm:items-start">
                  <span className="rounded bg-[#E8EEF8] px-1.5 py-0.5 font-mono text-xs font-semibold text-[#2458A6]">
                    <span className="sr-only">Ghế </span>{ticket.seatName}
                  </span>
                  <span className="font-semibold text-[#263449]">{ticket.passengerName}</span>
                </div>
              </td>
              <td role="cell" className="col-span-2 row-start-2 min-w-0 align-top @sm:px-2.5">
                <span className="text-xs font-medium text-[#3D4E66] @sm:sr-only">Điểm đón</span>
                <TicketPickup ticket={ticket} />
              </td>
              <td role="cell" className="col-span-2 row-start-3 min-w-0 align-top @sm:px-2.5">
                <div className="flex min-w-0 flex-wrap items-start gap-1 @sm:flex-col">
                  <TicketStatusBadge status={ticket.status} invoiceStatus={invoiceStatus} />
                  {checkInApplicable && <CheckInStatusBadge status={ticket.checkInStatus} />}
                  {checkInApplicable && ticket.checkInTime && (
                    <p className="text-xs tabular-nums text-[#3D4E66]">
                      Lên xe lúc: {formatVietnamTimestamp(ticket.checkInTime)}
                    </p>
                  )}
                </div>
              </td>
              <td role="cell" className="col-start-2 row-start-1 text-right align-top text-[#263449] @sm:pl-2.5 @sm:pr-3 sm:@sm:pr-4">
                {ticket.unitPrice != null ? (
                  <div className="space-y-0.5 tabular-nums">
                    {showStrikethrough && (
                      <del className="block wrap-anywhere text-xs font-normal text-[#616161]">
                        <span className="sr-only">Giá gốc </span>
                        {formatVnd(originalUnitPrice!)}
                      </del>
                    )}
                    <p className="wrap-anywhere text-sm font-semibold text-[#263449]">
                      <span className="sr-only">{showStrikethrough ? "Giá sau giảm tuyến " : "Giá ghế theo chuyến "}</span>
                      {formatVnd(ticket.unitPrice)}
                    </p>
                  </div>
                ) : (
                  <span className="text-xs text-[#3D4E66]">—<span className="sr-only"> Chưa có giá ghế</span></span>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function InvoicePaymentLedger({ invoice }: { invoice: ManagedInvoiceView }) {
  const paymentSummary = summarizeInvoicePayments(invoice);
  const labelClass = "text-xs text-[#3D4E66]";
  const fare = invoice.fareBreakdown;
  const originalSubtotal = parseBigIntSafe(fare?.original_subtotal) ?? BigInt(0);
  const departureDiscount = parseBigIntSafe(fare?.departure_discount) ?? BigInt(0);
  const subtotalAfterRoute =
    originalSubtotal > departureDiscount ? originalSubtotal - departureDiscount : BigInt(0);
  const hasGroupDiscount = Boolean(fare && fare.group_discount !== "0");
  const hasVoucherDiscount = Boolean(fare && fare.voucher_code && fare.voucher_discount !== "0");
  const hasInvoiceDiscounts = hasGroupDiscount || hasVoucherDiscount;
  const paymentFooterSurface = invoice.status === "Paid"
    ? "bg-[#E8F5E9]/55"
    : invoice.status === "Pending"
      ? "bg-[#FFF8E1]/75"
      : "bg-[#F3F6FB]";

  return (
    <div className="border-t border-[#D8E2EF] print:bg-white">
      <dl className="divide-y divide-[#E8EEF8] bg-white text-sm">
        {fare && (
          <div className="flex items-start justify-between gap-3 px-3 py-2.5 sm:px-4">
            <dt className="min-w-0">
              <span className="font-medium text-[#263449]">Tạm tính ({fare.seat_count} ghế)</span>
              {departureDiscount > BigInt(0) && (
                <span className="mt-0.5 block text-xs font-normal tabular-nums text-[#616161]">
                  (Đã bao gồm ưu đãi giảm giá tuyến −{formatVnd(fare.departure_discount)})
                </span>
              )}
            </dt>
            <dd className="shrink-0 font-semibold tabular-nums text-[#263449]">
              {formatVnd(subtotalAfterRoute.toString())}
            </dd>
          </div>
        )}
        {hasGroupDiscount && fare && (
          <div className="flex items-baseline justify-between gap-3 px-3 py-2 sm:px-4">
            <dt className="min-w-0 wrap-anywhere text-[#3D4E66]">
              Giảm mua nhiều ghế ({fare.group_percent}%)
            </dt>
            <dd className="shrink-0 font-semibold tabular-nums text-[#186734]">
              −{formatVnd(fare.group_discount)}
            </dd>
          </div>
        )}
        {hasVoucherDiscount && fare?.voucher_code && (
          <div className="flex items-baseline justify-between gap-3 px-3 py-2 sm:px-4">
            <dt className="min-w-0 wrap-anywhere text-[#3D4E66]">
              Mã giảm giá ({fare.voucher_code})
            </dt>
            <dd className="shrink-0 font-semibold tabular-nums text-[#186734]">
              −{formatVnd(fare.voucher_discount)}
            </dd>
          </div>
        )}
        <div className="flex items-baseline justify-between gap-3 bg-[#F7FAFE] px-3 py-2.5 sm:px-4">
          <dt className="font-bold text-[#263449]">Tổng thanh toán</dt>
          <dd className="text-base font-bold tabular-nums text-[#1A4280]">
            {formatVnd(paymentSummary.ticketAmount)}
          </dd>
        </div>
        {paymentSummary.receivedAmount !== null && (
          <div className="flex items-baseline justify-between gap-3 px-3 py-2 sm:px-4">
            <dt className={labelClass}>Tiền thực nhận</dt>
            <dd className="font-semibold tabular-nums text-[#263449]">
              {formatVnd(paymentSummary.receivedAmount)}
            </dd>
          </div>
        )}
      </dl>
      <div className={cn("flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-[#D8E2EF] px-3 py-2.5 sm:px-4 print:bg-white", paymentFooterSurface)}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-[#3D4E66]">Thanh toán</span>
          <InvoiceStatusBadge status={invoice.status} />
        </div>
        {invoice.status === "Paid" && (
          <p
            className="text-xs tabular-nums text-[#3D4E66]"
            title="Thời điểm hệ thống ghi nhận giao dịch thành công đầu tiên (giờ Việt Nam)"
          >
            Thanh toán lúc:{" "}
            <strong className="font-semibold text-[#263449]">
              {paymentSummary.paidAt ? formatVietnamTimestamp(paymentSummary.paidAt) : "Chưa có mốc ghi nhận"}
            </strong>
          </p>
        )}
        {(invoice.status === "Pending" || invoice.status === "Expired") && (
          <p className="text-xs tabular-nums text-[#3D4E66]">
            {invoice.status === "Pending" ? "Giữ ghế đến: " : "Giữ ghế hết hạn lúc: "}
            <strong className="font-semibold text-[#263449]">{formatVietnamTimestamp(invoice.expiresAt)}</strong>
          </p>
        )}
        {hasInvoiceDiscounts && (
          <p className="basis-full text-xs text-[#3D4E66]">Giảm nhóm và voucher được tính trên cả hóa đơn.</p>
        )}
      </div>
    </div>
  );
}

function InvoiceSummary({ invoice, onSelectCustomer, onSelectDeparture }: {
  invoice: ManagedInvoiceView;
  onSelectCustomer: (customerId: number, customerName: string) => void;
  onSelectDeparture: (departureId: number) => void;
}) {
  const snapshot = formatResponsibleStaffSnapshot(invoice);
  const paymentSummary = summarizeInvoicePayments(invoice);
  const customerId = invoice.customerId;
  const contact = [invoice.customerPhone, invoice.customerEmail].filter(Boolean).join(" · ");
  const relatedLink = `mt-1 cursor-pointer rounded text-left text-xs font-semibold text-[#2458A6] underline underline-offset-4 hover:text-[#1A4280] print:hidden ${focusBlue}`;
  const labelClass = "text-xs text-[#3D4E66]";
  return (
    <section aria-label="Thông tin hóa đơn" className="@container space-y-3">
      <h3 className="sr-only">Thông tin hóa đơn</h3>

      {paymentSummary.needsReviewCount > 0 && paymentSummary.needsReviewAmount !== null && (
        <div className="space-y-2 rounded-[8px] border border-[#E6C775] bg-[#FFF8E1]/75 px-3.5 py-3 text-xs text-[#263449] print:bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-[#8A5A00]">Đối soát</h4>
            <span className="font-semibold tabular-nums text-[#8A5A00]">
              {paymentSummary.needsReviewCount} giao dịch · {formatVnd(paymentSummary.needsReviewAmount)}
            </span>
          </div>
          <ul className="space-y-1.5 border-t border-[#E6C775]/60 pt-2">
            {paymentSummary.needsReviewPayments.map(payment => (
              <li key={payment.paymentId} className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="tabular-nums text-[#3D4E66]">
                  Ghi nhận giao dịch lúc: <strong className="text-[#263449]">{formatVietnamTimestamp(payment.createdAt)}</strong>
                </span>
                <span className="font-semibold tabular-nums text-[#8A5A00]">{formatVnd(payment.amount)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="space-y-2.5 rounded-[8px] border border-[#D8E2EF] bg-white px-3.5 py-3">
        <h4 className="text-sm font-semibold text-[#263449]">Thông tin đặt vé</h4>
        <dl className="grid gap-x-5 gap-y-3 text-sm @md:grid-cols-2">
          <div>
            <dt className={labelClass}>Người đặt vé</dt>
            <dd className="mt-1 wrap-anywhere font-semibold text-[#263449]">{invoice.customerName}</dd>
            {contact && <dd className="wrap-anywhere text-xs text-[#3D4E66]">{contact}</dd>}
            {customerId && (
              <dd>
                <button type="button" onClick={() => onSelectCustomer(customerId, invoice.customerName)} className={relatedLink}>
                  Lịch sử đặt vé
                </button>
              </dd>
            )}
          </div>
          <div>
            <dt className={labelClass}>Chuyến khởi hành</dt>
            <dd className="mt-1 wrap-anywhere font-semibold text-[#263449]">#{invoice.departureId} · {invoice.tripName}</dd>
            <dd className="text-xs tabular-nums text-[#3D4E66]">
              Khởi hành lúc: {formatVietnamTimestamp(invoice.departureAt)}
            </dd>
            <dd>
              <button type="button" onClick={() => onSelectDeparture(invoice.departureId)} className={relatedLink}>
                Hóa đơn cùng chuyến
              </button>
            </dd>
          </div>
          <div>
            <dt className={labelClass}>Nhân viên phụ trách lúc lập hóa đơn</dt>
            <dd className="mt-1 wrap-anywhere font-semibold text-[#263449]">{snapshot.nameLabel}</dd>
            {snapshot.roleLabel && <dd className="text-xs text-[#3D4E66]">{snapshot.roleLabel}</dd>}
          </div>
          <div>
            <dt className={labelClass}>Đặt lúc</dt>
            <dd className="mt-1 text-xs font-semibold tabular-nums text-[#263449]">{formatVietnamTimestamp(invoice.createdAt)}</dd>
          </div>
        </dl>
      </div>
    </section>
  );
}
