"use client";

import { Printer } from "lucide-react";
import { FareLines } from "@/components/booking/fare-lines";
import { DetailPaneShell } from "@/components/ui/master-detail-split";
import { useEffect, useId, useRef } from "react";
import { formatVnd } from "@/lib/catalog-client";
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

  return (
    <DetailPaneShell
      headingId={headingId}
      headingRef={heading}
      title={`Hóa đơn #${invoiceId}`}
      subtitle={invoice?.paymentCode ? <p className="wrap-anywhere font-mono">{invoice.paymentCode}</p> : undefined}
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
    >
      <section aria-label="Chi tiết vé">
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <h3 className="text-base font-bold text-[#263449]">Danh sách vé</h3>
          {invoice && !loading && !error && (
            <p className="rounded-[5px] bg-[#E8EEF8] px-2.5 py-0.5 text-xs font-semibold tabular-nums text-[#2458A6]">
              {invoice.ticketCount ?? invoice.tickets.length} vé
            </p>
          )}
        </div>
        {loading ? (
          <p role="status" className="rounded-[8px] border border-[#D8E2EF] bg-[#F3F6FB] p-4 text-sm text-[#3D4E66]">
            Đang tải danh sách vé và điểm đón…
          </p>
        ) : error || !invoice ? (
          <div role="alert" className="space-y-2 rounded-[8px] border border-[#D8E2EF] bg-white p-4 text-sm">
            <p className="font-semibold text-[#C62828]">{error ?? "Không thể tải chi tiết hóa đơn lúc này."}</p>
            <button type="button" onClick={onRetry} className={`font-semibold text-[#2458A6] underline ${focusBlue}`}>
              Thử tải lại
            </button>
          </div>
        ) : invoice.tickets.length ? (
          <>
            <InvoiceTickets tickets={invoice.tickets} invoiceStatus={invoice.status} />
            {invoice.fareBreakdown && (invoice.fareBreakdown.group_discount !== "0" || invoice.fareBreakdown.voucher_discount !== "0") && (
              <p className="mt-2 text-xs text-[#3D4E66]">Giảm nhóm và voucher được tính trên cả hóa đơn.</p>
            )}
          </>
        ) : (
          <p className="rounded-[8px] border border-[#D8E2EF] bg-[#F3F6FB] p-4 text-sm text-[#3D4E66]">Hóa đơn này chưa có vé.</p>
        )}
      </section>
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

function InvoiceTickets({
  tickets,
  invoiceStatus,
}: {
  tickets: InvoiceTicket[];
  invoiceStatus: ManagedInvoiceStatus;
}) {
  return (
    <div className="@container rounded-[8px] border border-[#D8E2EF]">
      <table role="table" aria-label="Vé trong hóa đơn" className="block w-full table-fixed border-separate border-spacing-0 text-left text-sm @sm:table">
        <thead role="rowgroup" className="sr-only @sm:not-sr-only @sm:table-header-group">
          <tr role="row" className="bg-[#1A4280] text-xs font-semibold text-white [&>th]:border-b [&>th]:border-[#163669] [&>th]:px-2 [&>th]:py-2.5 2xl:[&>th]:px-2.5">
            <th role="columnheader" scope="col" className="w-[25%] rounded-tl-[7px]">Ghế · Hành khách</th>
            <th role="columnheader" scope="col" className="w-[29%]">Điểm đón</th>
            <th role="columnheader" scope="col" className="w-[20%] text-right">Giá ghế theo chuyến</th>
            <th role="columnheader" scope="col" className="rounded-tr-[7px]">Vé và lên xe</th>
          </tr>
        </thead>
        <tbody role="rowgroup" className="block @sm:table-row-group">
          {tickets.map(ticket => {
            const checkInApplicable = invoiceStatus === "Paid" && ticket.status === "Valid";
            return (
              <tr
                key={ticket.detailId}
                role="row"
                className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-2 bg-white px-2.5 py-3 even:bg-[#F7FAFE] not-last:border-b not-last:border-[#E8EEF8] @sm:table-row @sm:[&>td]:px-2 @sm:[&>td]:py-2.5 2xl:@sm:[&>td]:px-2.5 @sm:not-last:[&>td]:border-b @sm:not-last:[&>td]:border-[#E8EEF8] print:break-inside-avoid"
              >
                <td role="cell" className="min-w-0 wrap-anywhere align-top">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 @sm:flex-col @sm:items-start">
                    <span className="rounded bg-[#E8EEF8] px-1.5 py-0.5 font-mono text-xs font-semibold text-[#2458A6]">
                      <span className="sr-only">Ghế </span>{ticket.seatName}
                    </span>
                    <span className="font-semibold text-[#263449]">{ticket.passengerName}</span>
                  </div>
                </td>
                <td role="cell" className="col-span-2 row-start-2 min-w-0 align-top">
                  <span className="text-xs font-medium text-[#3D4E66] @sm:sr-only">Điểm đón</span>
                  <TicketPickup ticket={ticket} />
                </td>
                <td role="cell" className="col-start-2 row-start-1 text-right align-top text-[#263449]">
                  {ticket.unitPrice != null ? (
                    <p className="whitespace-nowrap text-sm font-semibold tabular-nums">
                      <span className="sr-only">Giá ghế theo chuyến </span>{formatVnd(ticket.unitPrice)}
                    </p>
                  ) : (
                    <span className="text-xs text-[#3D4E66]">—<span className="sr-only"> Chưa có giá ghế</span></span>
                  )}
                </td>
                <td role="cell" className="col-span-2 min-w-0 align-top">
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
              </tr>
            );
          })}
        </tbody>
      </table>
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
  const paymentSurface = invoice.status === "Paid"
    ? "border-[#C8E6C9] bg-[#E8F5E9]/55"
    : invoice.status === "Pending"
      ? "border-[#E6C775] bg-[#FFF8E1]/80"
      : "border-[#D8E2EF] bg-[#F3F6FB]";
  return (
    <section aria-label="Thông tin hóa đơn" className="@container space-y-3">
      <h3 className="text-base font-bold text-[#263449]">Thông tin hóa đơn</h3>
      <div className={`rounded-[8px] border px-3.5 py-3 print:bg-white ${paymentSurface}`}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-semibold text-[#263449]">Thanh toán</h4>
          <InvoiceStatusBadge status={invoice.status} />
        </div>
        <dl className="space-y-1.5 text-sm">
          {invoice.fareBreakdown && <FareLines fare={invoice.fareBreakdown} />}
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <dt className={labelClass}>{invoice.fareBreakdown && invoice.fareBreakdown.savings_amount !== "0" ? "Tổng sau giảm" : "Tổng tiền vé"}</dt>
            <dd className="text-base font-bold tabular-nums text-[#263449]">{formatVnd(paymentSummary.ticketAmount)}</dd>
          </div>
          {paymentSummary.receivedAmount !== null && (
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <dt className={labelClass}>Tiền thực nhận</dt>
              <dd className="font-semibold tabular-nums text-[#263449]">{formatVnd(paymentSummary.receivedAmount)}</dd>
            </div>
          )}
          {invoice.status === "Paid" && (
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <dt
                className={labelClass}
                title="Thời điểm hệ thống ghi nhận giao dịch thành công đầu tiên (giờ Việt Nam)"
              >
                Thanh toán lúc
              </dt>
              <dd className="text-xs font-semibold tabular-nums text-[#263449]">
                {paymentSummary.paidAt ? formatVietnamTimestamp(paymentSummary.paidAt) : "Chưa có mốc ghi nhận"}
              </dd>
            </div>
          )}
          {(invoice.status === "Pending" || invoice.status === "Expired") && (
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <dt className={labelClass}>{invoice.status === "Pending" ? "Giữ ghế đến" : "Giữ ghế hết hạn lúc"}</dt>
              <dd className="text-xs font-semibold tabular-nums text-[#263449]">{formatVietnamTimestamp(invoice.expiresAt)}</dd>
            </div>
          )}
        </dl>
      </div>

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
