"use client";

import { openRecordFromRow, recordRowClass } from "@/components/ui/record-activation";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { ClipboardCheck, Search } from "lucide-react";
import { formatVnd } from "@/lib/catalog-client";
import { formatVietnamTimestamp } from "@/lib/vietnam-time";
import { VietnamTimeCell } from "@/components/ui/vietnam-time-cell";
import { adminPaymentSource, privateReadScope, type PaymentReviewView, type PrivatePageSource } from "@/lib/payment-ui";
import { usePrivatePage } from "./use-private-page";
import { PrivateReadNotice } from "./private-read-notice";
import { Drawer, buttonOutline, buttonYellow } from "@/components/accounts/ui-parts";
import { filterControlClass, filterToolbarClass } from "@/components/ui/filter-toolbar";

const control = filterControlClass;

function PaymentStatus({ status }: { status: PaymentReviewView["status"] }) {
  return <span className={`inline-block whitespace-nowrap rounded-[5px] px-2 py-1 text-xs font-semibold ${status === "NeedsReview" ? "bg-[#FFF8E1] text-[#8A5A00]" : "bg-[#E8F5E9] text-[#186734]"}`}>{status === "NeedsReview" ? "Chờ đối soát" : "Đã ghi nhận"}</span>;
}

// Reads P03 /api/admin/payments by default (read-only); tests may inject another source.
export function AdminPaymentReview({ source = adminPaymentSource }: { source?: PrivatePageSource<PaymentReviewView> }) {
  const session = useSession();
  const identity = privateReadScope("payments", session.status, session.data?.user);
  return <AdminPaymentWorkspace key={`${session.status}:${identity}`} source={source} />;
}

function AdminPaymentWorkspace({ source }: { source?: PrivatePageSource<PaymentReviewView> }) {
  const [params, setParams] = useState({ page: 1, filter: "NeedsReview", query: "" });
  const [filterDraft, setFilterDraft] = useState("NeedsReview");
  const [queryDraft, setQueryDraft] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const read = usePrivatePage("payments", source, params);
  if (read.data && params.page > Math.max(1, read.data.totalPages)) {
    setParams(current => ({ ...current, page: Math.max(1, read.data!.totalPages) }));
    setSelectedId(null);
  }
  const selected = read.data?.items.find(item => item.id === selectedId);
  const canFilter = !!source && (read.phase === "ready" || read.phase === "error");
  function filter(event: FormEvent) {
    event.preventDefault();
    if (!canFilter) return;
    setSelectedId(null);
    setParams({ page: 1, filter: filterDraft, query: queryDraft.trim() });
  }
  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4"><h1 className="text-2xl font-bold text-[#263449]">Đối soát thanh toán</h1><button type="button" disabled={!source || read.phase !== "ready"} onClick={read.refresh} className={buttonOutline}>Cập nhật giao dịch</button></div>
    <p className="rounded-[8px] border border-[#D8E2EF] bg-[#E8EEF8]/55 px-4 py-3 text-sm leading-6 text-[#263449]">Màn hình này dùng để xem thông tin. Không xác nhận thanh toán, sửa tiền hoặc hoàn tiền tại đây; các giao dịch chưa được xử lý hợp lệ tiếp tục chờ đối soát.</p>
    <form onSubmit={filter} className={`${filterToolbarClass} grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,12rem)_auto]`}>
      <div className="min-w-0"><label htmlFor="payment-query" className="text-sm font-semibold text-[#263449]">Tìm giao dịch hoặc mã thanh toán</label><input id="payment-query" value={queryDraft} maxLength={100} disabled={!canFilter} onChange={event => setQueryDraft(event.target.value)} className={`${control} mt-1 w-full`} /></div>
      <div><label htmlFor="payment-filter" className="text-sm font-semibold text-[#263449]">Trạng thái</label><select id="payment-filter" value={filterDraft} disabled={!canFilter} onChange={event => setFilterDraft(event.target.value)} className={`${control} mt-1 w-full`}><option value="NeedsReview">Chờ đối soát</option><option value="Success">Đã ghi nhận</option><option value="all">Tất cả</option></select></div>
      <button type="submit" disabled={!canFilter} className={`${buttonYellow} self-end`}><Search aria-hidden="true" className="size-4" />Áp dụng bộ lọc</button>
    </form>
    <PrivateReadNotice phase={read.phase} kind="payments" onRetry={read.refresh} />
    {read.data && <>
      <p role="status" className="text-sm text-[#3D4E66]">{read.data.totalItems} giao dịch theo bộ lọc · không tự tính doanh thu từ danh sách này</p>
      {read.data.items.length ? <div role="region" aria-label="Danh sách giao dịch đối soát" tabIndex={0} className="relative overflow-x-auto rounded-[8px] border border-[#D8E2EF] bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2458A6]"><table className="w-full min-w-[700px] border-collapse text-sm"><caption className="sr-only">Danh sách giao dịch và trạng thái đối soát do hệ thống cung cấp</caption><thead className="border-b border-[#163669] bg-[#1A4280] text-left text-xs font-semibold text-white"><tr><th scope="col" className="px-4 py-3 font-semibold">Mã giao dịch</th><th scope="col" className="px-4 py-3 font-semibold">Ghi nhận giao dịch lúc</th><th scope="col" className="px-4 py-3 font-semibold">Hóa đơn</th><th scope="col" className="px-4 py-3 text-right font-semibold">Số tiền nhận</th><th scope="col" className="px-4 py-3 text-center font-semibold">Trạng thái</th><th scope="col" className="px-4 py-3"><span className="sr-only">Chi tiết</span></th></tr></thead><tbody className="divide-y divide-[#E8EEF8]">{read.data.items.map(payment => <tr key={payment.id} className={`bg-white even:bg-[#F7FAFE] hover:bg-[#EEF4FC] ${recordRowClass}`} onClick={openRecordFromRow}><th scope="row" className="max-w-56 px-4 py-3 text-left font-normal text-[#263449]"><p className="font-mono font-semibold break-all">{payment.transactionReference}</p></th><td className="px-4 py-3 text-[#263449]"><VietnamTimeCell iso={payment.receivedAt} emphasize /></td><td className="px-4 py-3 text-[#263449]">{payment.invoice ? <><p className="font-mono font-semibold">#{payment.invoice.id}</p><p className="mt-1 text-xs text-[#3D4E66] break-all">{payment.invoice.paymentCode}</p></> : <span className="text-[#3D4E66]">Chưa khớp hóa đơn</span>}</td><td className="px-4 py-3 text-right font-mono font-semibold whitespace-nowrap tabular-nums text-[#263449]">{formatVnd(payment.receivedAmount)}</td><td className="px-4 py-3 text-center"><PaymentStatus status={payment.status} /></td><td className="px-4 py-3"><button type="button" data-record onClick={() => setSelectedId(payment.id)} aria-label={`Xem giao dịch ${payment.transactionReference}`} className="min-h-11 whitespace-nowrap font-semibold text-[#2458A6] underline underline-offset-4 hover:text-[#1A4280]">Chi tiết</button></td></tr>)}</tbody></table></div> : <div className="space-y-3 rounded-[8px] border border-[#D8E2EF] bg-white py-10 text-center"><ClipboardCheck aria-hidden="true" className="mx-auto size-9 text-[#3D4E66]" /><h2 className="font-bold text-[#263449]">Không có giao dịch khớp bộ lọc</h2><p className="text-sm text-[#3D4E66]">Bạn có thể thay đổi trạng thái hoặc từ khóa để kiểm tra danh sách khác.</p></div>}
      {read.data.totalPages > 1 && <nav aria-label="Phân trang giao dịch" className="flex flex-wrap items-center justify-between gap-3"><button type="button" disabled={params.page <= 1} onClick={() => setParams(current => ({ ...current, page: current.page - 1 }))} className={buttonOutline}>Trang trước</button><p className="text-sm text-[#263449]">Trang {read.data.page}/{read.data.totalPages}</p><button type="button" disabled={params.page >= read.data.totalPages} onClick={() => setParams(current => ({ ...current, page: current.page + 1 }))} className={buttonOutline}>Trang sau</button></nav>}
    </>}
    {selected && <Drawer key={`${read.identityKey}:${selected.id}`} title="Chi tiết giao dịch" onClose={() => setSelectedId(null)}>
      <div className="space-y-2 rounded-[8px] border border-[#D8E2EF] bg-[#E8EEF8]/45 p-3.5 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <PaymentStatus status={selected.status} />
          <span className="text-base font-bold tabular-nums text-[#263449]">{formatVnd(selected.receivedAmount)}</span>
        </div>
        <p className="text-xs text-[#3D4E66]">
          Ghi nhận giao dịch lúc:{" "}
          <strong className="tabular-nums text-[#263449]">{formatVietnamTimestamp(selected.receivedAt)}</strong>
        </p>
      </div>
      <dl className="mt-4 divide-y divide-[#E8EEF8] rounded-[8px] border border-[#D8E2EF] bg-[#F3F6FB]/60 px-3.5 text-sm">{[["Lý do cần đối soát", selected.reason ?? "Chưa có lý do chi tiết"], ["Mã giao dịch", selected.transactionReference]].map(([label, value]) => <div key={label} className="py-3"><dt className="text-[#3D4E66]">{label}</dt><dd className="mt-1 font-semibold text-[#263449] break-words">{value}</dd></div>)}</dl>
      <h3 className="mt-5 border-t border-[#D8E2EF] pt-4 font-bold text-[#263449]">Hóa đơn liên quan</h3>
      {selected.invoice ? <><dl className="mt-3 space-y-3 rounded-[8px] border border-[#D8E2EF] bg-[#F3F6FB]/60 p-3.5 text-sm">{[["Số hóa đơn", `#${selected.invoice.id}`], ["Mã thanh toán", selected.invoice.paymentCode], ["Tuyến", selected.invoice.tripName], ["Tổng hóa đơn", formatVnd(selected.invoice.totalAmount)], ["Trạng thái hóa đơn", { Pending: "Chờ thanh toán", Paid: "Đã thanh toán", Expired: "Hết hạn giữ ghế", Cancelled: "Đã hủy · Dữ liệu cũ" }[selected.invoice.status]], ["Nhân viên phụ trách hóa đơn", selected.invoice.responsibleName ?? "Chưa có thông tin"]].map(([label, value]) => <div key={label}><dt className="text-[#3D4E66]">{label}</dt><dd className="mt-1 font-semibold text-[#263449] break-words">{value}</dd></div>)}</dl><Link href={`/checkout/invoices/${selected.invoice.id}`} className="mt-5 inline-flex min-h-11 items-center text-sm font-semibold text-[#2458A6] underline underline-offset-4 hover:text-[#1A4280]">Xem hóa đơn #{selected.invoice.id}</Link></> : <p className="mt-3 text-sm text-[#3D4E66]">Hệ thống chưa xác định hóa đơn cho giao dịch này. Không tự gán hoặc xác nhận tiền từ màn hình này.</p>}
      <p className="mt-5 border-t border-[#D8E2EF] pt-4 text-sm text-[#3D4E66]">Thông tin chỉ để đối chiếu. Không suy ra giao dịch thành công từ số tiền hoặc trạng thái hóa đơn hiển thị tại đây.</p>
    </Drawer>}
  </div>;
}
