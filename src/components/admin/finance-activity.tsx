"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Tag } from "@/components/accounts/ui-parts";
import {
  FINANCE_CHECKIN_DEFS, FINANCE_DEPARTURE_DEFS, FINANCE_INVOICE_DEFS, FINANCE_STOCK_RECEIPT_DEFS,
  FINANCE_TICKET_DEFS, formatMoney, normalizeActivityCounts, normalizePaymentActivity,
  type ActivityStatusItem,
} from "@/lib/admin-insights-ui";
import { formatCount } from "@/lib/customer-account-ui";
import { cn } from "@/lib/utils";
import type { FinanceActivity } from "@/schemas/report";

const focusBlue = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2458A6]";

export function FinanceActivitySection({
  activity,
  periodLabel,
}: {
  activity: FinanceActivity;
  periodLabel: string;
}) {
  const payments = normalizePaymentActivity(activity.payments);
  const invoices = normalizeActivityCounts(activity.invoices, FINANCE_INVOICE_DEFS);
  const tickets = normalizeActivityCounts(activity.tickets, FINANCE_TICKET_DEFS);
  const departures = normalizeActivityCounts(activity.departures, FINANCE_DEPARTURE_DEFS);
  const checkIns = normalizeActivityCounts(activity.check_in, FINANCE_CHECKIN_DEFS);
  const receipts = normalizeActivityCounts(activity.stock_receipts, FINANCE_STOCK_RECEIPT_DEFS);

  const needsReview = payments.find((row) => row.status === "NeedsReview") ?? { count: 0, amount: "0" };
  const pendingReceipts = receipts.find((row) => row.status === "Pending")?.count ?? 0;
  const returnedReceipts = receipts.find((row) => row.status === "Returned")?.count ?? 0;
  const pendingInvoices = invoices.find((row) => row.status === "Pending")?.count ?? 0;
  const draftDepartures = departures.find((row) => row.status === "Draft")?.count ?? 0;
  const hasUrgentQueue = needsReview.count > 0 || pendingReceipts > 0 || returnedReceipts > 0;

  return (
    <section aria-labelledby="activity-heading" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="activity-heading" className="text-lg font-bold text-[#263449]">Hoạt động nghiệp vụ trong kỳ</h2>
          <p className="mt-0.5 text-sm text-[#3D4E66]">
            Phạm vi đang lọc: <strong className="font-semibold text-[#263449]">{periodLabel}</strong>
          </p>
        </div>
      </div>

      <div className={cn(
        "rounded-[8px] border p-4",
        hasUrgentQueue ? "border-[#E6C775] bg-[#FFF8E1]" : "border-[#D8E2EF] bg-white",
      )}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[#263449]">Việc cần xử lý trong kỳ</h3>
          <Tag tone={hasUrgentQueue ? "warning" : "success"}>
            {hasUrgentQueue ? "Có việc chờ xử lý" : "Không có tồn đọng gấp"}
          </Tag>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <PriorityQueueRow
            label="Giao dịch chờ đối soát"
            detail={`${formatCount(needsReview.count)} giao dịch · ${formatMoney(needsReview.amount)}`}
            href="/admin/reconciliation"
            action="Mở đối soát"
            highlight={needsReview.count > 0}
            urgentSurface={hasUrgentQueue}
          />
          <PriorityQueueRow
            label="Phiếu nhập kho cần xử lý"
            detail={`${formatCount(pendingReceipts)} chờ duyệt · ${formatCount(returnedReceipts)} đã trả lại`}
            href="/staff/supplies/receipts"
            action="Mở phiếu nhập"
            highlight={pendingReceipts > 0 || returnedReceipts > 0}
            urgentSurface={hasUrgentQueue}
          />
          <PriorityQueueRow
            label="Giữ ghế và chuyến nháp"
            detail={`${formatCount(pendingInvoices)} hóa đơn chờ thanh toán · ${formatCount(draftDepartures)} chuyến nháp`}
            href="/staff/invoices"
            action="Hóa đơn & vé"
            highlight={pendingInvoices > 0 || draftDepartures > 0}
            urgentSurface={hasUrgentQueue}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <section aria-labelledby="act-sales-heading" className="flex flex-col justify-between rounded-[8px] border border-[#D8E2EF] bg-white p-4 sm:p-5">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="act-sales-heading" className="text-base font-bold text-[#263449]">Bán vé và đối soát</h3>
              <Link href="/admin/reconciliation" className={cn("text-xs font-semibold text-[#2458A6] underline underline-offset-4 hover:text-[#1A4280]", focusBlue)}>
                Đối soát
              </Link>
            </div>

            <div>
              <p className="mb-2 text-xs font-semibold text-[#3D4E66]">Thanh toán theo ngày tiền đến</p>
              <ul className="divide-y divide-[#E8EEF8]">
                {payments.map((row) => (
                  <li key={row.status} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <Tag tone={row.tone}>{row.label}</Tag>
                    <div className="text-left tabular-nums sm:text-right">
                      <span className="font-semibold text-[#263449]">{formatCount(row.count)} giao dịch</span>
                      <p className={cn("text-xs", row.status === "NeedsReview" && row.count > 0 ? "font-bold text-[#8A5A00]" : "text-[#3D4E66]")}>
                        {row.status === "NeedsReview" ? "Tiền chờ đối soát: " : "Tiền đã nhận: "}
                        {formatMoney(row.amount)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <div className="border-t border-[#E8EEF8] pt-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#3D4E66]">Hóa đơn lập trong kỳ</p>
                <Link href="/staff/invoices" className={cn("text-xs font-semibold text-[#2458A6] underline underline-offset-4 hover:text-[#1A4280]", focusBlue)}>
                  Xem hóa đơn
                </Link>
              </div>
              <StatusCountList items={invoices} unit="hóa đơn" />
            </div>

            <div className="border-t border-[#E8EEF8] pt-3">
              <p className="mb-2 text-xs font-semibold text-[#3D4E66]">Vé thuộc các hóa đơn trên</p>
              <StatusCountList items={tickets} unit="vé" />
            </div>
          </div>

          <p className="mt-4 border-t border-[#E8EEF8] pt-3 text-xs text-[#3D4E66]">
            Chờ đối soát gồm cả giao dịch chưa khớp hóa đơn; giữ ghế quá hạn được tính trong Hết hạn giữ ghế.
          </p>
        </section>

        <section aria-labelledby="act-ops-heading" className="flex flex-col justify-between rounded-[8px] border border-[#D8E2EF] bg-white p-4 sm:p-5">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="act-ops-heading" className="text-base font-bold text-[#263449]">Vận hành chuyến và lên xe</h3>
              <Link href="/staff" className={cn("text-xs font-semibold text-[#2458A6] underline underline-offset-4 hover:text-[#1A4280]", focusBlue)}>
                Vận hành chuyến
              </Link>
            </div>

            <div>
              <p className="mb-2 text-xs font-semibold text-[#3D4E66]">Chuyến theo ngày khởi hành trong kỳ</p>
              <StatusCountList items={departures} unit="chuyến" />
            </div>

            <div className="border-t border-[#E8EEF8] pt-3">
              <p className="mb-2 text-xs font-semibold text-[#3D4E66]">Điểm danh vé hợp lệ (hóa đơn đã thanh toán)</p>
              <StatusCountList items={checkIns} unit="vé" />
            </div>
          </div>

          <p className="mt-4 border-t border-[#E8EEF8] pt-3 text-xs text-[#3D4E66]">
            Số liệu điểm danh lấy từ các vé hợp lệ thuộc hóa đơn đã thanh toán lập trong kỳ đang chọn.
          </p>
        </section>

        <section aria-labelledby="act-receipts-heading" className="flex flex-col justify-between rounded-[8px] border border-[#D8E2EF] bg-white p-4 sm:p-5">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="act-receipts-heading" className="text-base font-bold text-[#263449]">Phiếu nhập kho</h3>
              <Link href="/staff/supplies/receipts" className={cn("text-xs font-semibold text-[#2458A6] underline underline-offset-4 hover:text-[#1A4280]", focusBlue)}>
                Phiếu nhập &amp; hóa đơn
              </Link>
            </div>

            <div>
              <p className="mb-2 text-xs font-semibold text-[#3D4E66]">Trạng thái hiện tại theo ngày lập phiếu</p>
              <StatusCountList items={receipts} unit="phiếu" />
            </div>
          </div>

          <p className="mt-4 border-t border-[#E8EEF8] pt-3 text-xs text-[#3D4E66]">
            Phiếu đếm theo ngày lập; tổng chi mua vật tư ở bảng Thu, chi trong 3 năm tính theo ngày nhập kho đã ghi nhận.
          </p>
        </section>
      </div>
    </section>
  );
}

function PriorityQueueRow({
  label,
  detail,
  href,
  action,
  highlight,
  urgentSurface,
}: {
  label: string;
  detail: string;
  href: string;
  action: string;
  highlight: boolean;
  urgentSurface: boolean;
}) {
  return (
    <div className={cn(
      "flex flex-wrap items-center justify-between gap-3 border-t pt-2.5 md:border-l md:border-t-0 md:pl-3 md:pt-0 md:first:border-l-0 md:first:pl-0",
      urgentSurface ? "border-[#E6C775]/75" : "border-[#E8EEF8]",
    )}>
      <div className="min-w-0">
        <p className={cn("text-xs font-semibold", highlight ? "text-[#7A4F01]" : "text-[#3D4E66]")}>{label}</p>
        <p className="mt-0.5 text-sm font-bold tabular-nums text-[#263449]">{detail}</p>
      </div>
      <Link
        href={href}
        className={cn(
          "inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 rounded-[6px] border border-[#D8E2EF] bg-white px-3 text-xs font-semibold text-[#2458A6] transition-colors hover:border-[#2458A6] hover:bg-[#E8EEF8]",
          focusBlue,
        )}
      >
        {action} <ArrowRight aria-hidden="true" className="size-3.5" />
      </Link>
    </div>
  );
}

function StatusCountList({ items, unit }: { items: ActivityStatusItem[]; unit: string }) {
  const visibleItems = items.filter((item) => !(item.omitIfZero && item.count === 0));
  return (
    <ul className="divide-y divide-[#E8EEF8]">
      {visibleItems.map((item) => (
        <li key={item.status} className="flex items-center justify-between gap-2 py-1.5 text-sm">
          <Tag tone={item.tone}>{item.label}</Tag>
          <span className={cn(
            "tabular-nums",
            item.priority && item.count > 0 ? "font-bold text-[#8A5A00]" : item.count > 0 ? "font-semibold text-[#263449]" : "text-[#3D4E66]",
          )}>
            {formatCount(item.count)} {unit}
          </span>
        </li>
      ))}
    </ul>
  );
}
