"use client";

import { Pagination } from "@/components/ui/pagination";

import { FilterBar, FilterSelect } from "@/components/ui/filter-actions";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { useEffect, useId, useRef, useState } from "react";
import { Printer } from "lucide-react";
import { buttonOutline, Notice, SkeletonRows, StatTile } from "@/components/accounts/ui-parts";
import { useLoad } from "@/components/accounts/use-load";
import { Pill, TextAreaField } from "@/components/staff-ops/shared";
import { BackLink } from "@/components/ui/back-link";
import { Button } from "@/components/ui/button";
import { DetailPaneShell, MasterDetailSplit, alignedColumnHeaderClass, alignedPaneHeaderClass, useMasterColumnWidths } from "@/components/ui/master-detail-split";
import { openRecordFromRow, recordRowClass } from "@/components/ui/record-activation";
import { formatMoney } from "@/lib/admin-insights-ui";
import { AccountClientError, request } from "@/lib/customer-account-ui";
import { formatVietnamTimestamp } from "@/lib/vietnam-time";
import { VietnamTimeCell } from "@/components/ui/vietnam-time-cell";
import { cn } from "@/lib/utils";
import { stockReceiptStatuses, type StockReceiptDetail, type StockReceiptList, type StockReceiptStatus } from "@/schemas/stock-receipt";
import { StockReceiptEditor } from "./stock-receipt-editor";
import type { SupplierDto } from "@/schemas/suppliers";
import { SupplierDialog } from "./supplier-dialog";
import { RemoveWarehouseRecordDialog } from "./remove-warehouse-record-dialog";

const endpoint = "/api/staff/supplies/receipts";
const labels = { Draft: "Nháp", Pending: "Chờ duyệt", Returned: "Cần bổ sung", Posted: "Đã nhập kho" } as const;
const colors = { Draft: "gray", Pending: "amber", Returned: "red", Posted: "green" } as const;
type ReceiptEditor = { receipt?: StockReceiptDetail };
type ReceiptRole = "Admin" | "HRMgr";

function SignInNotice() {
  return <Notice tone="danger" title="Phiên đăng nhập đã kết thúc"
    action={<Link className={buttonOutline} href="/staff/login?callbackUrl=/staff/supplies/receipts">Đăng nhập lại</Link>} />;
}

export function StockReceiptWorkspace({ initialSupplierId = "" }: { initialSupplierId?: string }) {
  const session = useSession();
  if (session.status === "loading") return <SkeletonRows />;
  const actor = session.data?.user;
  if (session.status !== "authenticated" || !actor) return <SignInNotice />;
  if (actor.role !== "Admin" && actor.role !== "HRMgr") return <Notice tone="danger" title="Bạn không có quyền xem phiếu nhập" />;
  return <ReceiptView key={`${actor.user_id}:${actor.auth_version}:${initialSupplierId}`} initialSupplierId={initialSupplierId} role={actor.role} />;
}

function ReceiptView({ role, initialSupplierId }: { role: ReceiptRole; initialSupplierId: string }) {
  const [source, setSource] = useState<"current" | "legacy">("current");
  const [status, setStatus] = useState<StockReceiptStatus | "">("");
  const [supplierId, setSupplierId] = useState(initialSupplierId);
  const [draft, setDraft] = useState({ source, status, supplierId });
  const [addingSupplier, setAddingSupplier] = useState(false);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<number | null>(null);
  const receiptColumns = useMasterColumnWidths({ receipt: 100, created: 150 });
  const compact = selected !== null;
  const [editor, setEditor] = useState<ReceiptEditor | null>(null);
  const [removing, setRemoving] = useState<StockReceiptDetail | null>(null);
  const [revoked, setRevoked] = useState(false);
  const [notice, setNotice] = useState("");

  const detailTriggerRef = useRef<HTMLElement | null>(null);
  const savedScrollYRef = useRef<number | null>(null);
  const detailHeadingId = useId();
  const detailHeadingRef = useRef<HTMLHeadingElement>(null);
  const createButton = useRef<HTMLButtonElement>(null);

  function openDetail(receiptId: number) {
    if (selected === receiptId) return;
    if (selected === null) savedScrollYRef.current = window.scrollY;
    detailTriggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSelected(receiptId);
  }

  function closeDetail(restoreFocus = true) {
    const trigger = detailTriggerRef.current;
    const scrollY = savedScrollYRef.current;
    detailTriggerRef.current = null;
    savedScrollYRef.current = null;
    setSelected(null);
    if (restoreFocus) {
      requestAnimationFrame(() => {
        if (scrollY !== null) window.scrollTo(0, scrollY);
        trigger?.focus({ preventScroll: true });
      });
    }
  }

  function explain(error: unknown) {
    if (error instanceof AccountClientError) {
      if (error.status === 401) setRevoked(true);
      if (error.status === 409) return "Phiếu hoặc thông tin vật tư đã thay đổi. Kiểm tra lại đơn giá và chọn lại vật tư.";
      if (error.status === 422) return "Kiểm tra số lượng, đơn giá và thông tin phiếu.";
    }
    return error instanceof Error ? error.message : "Chưa thực hiện được thao tác.";
  }

  const query = new URLSearchParams({ source, page: String(page) });
  if (source === "current" && status) query.set("status", status);
  if (source === "current" && supplierId) query.set("supplier_id", supplierId);
  const suppliers = useLoad<SupplierDto[]>("suppliers", signal => request("/api/staff/supplies/suppliers", signal));
  const list = useLoad<StockReceiptList>(query.toString(), async signal => {
    try { return await request(`${endpoint}?${query}`, signal); }
    catch (error) { if (!signal.aborted) explain(error); throw error; }
  });
  const detail = useLoad<StockReceiptDetail | null>(selected === null ? null : String(selected), async signal => {
    if (selected === null) return null;
    try { return await request(`${endpoint}/${selected}`, signal); }
    catch (error) { if (!signal.aborted) explain(error); throw error; }
  });
  useEffect(() => {
    if (selected !== null) {
      detailHeadingRef.current?.focus({ preventScroll: window.matchMedia("(min-width: 80rem)").matches });
    }
  }, [selected]);
  if (revoked) return <SignInNotice />;
  const records = list.state.phase === "ready" ? list.state.data : null;
  const current = selected !== null && detail.state.phase === "ready" ? detail.state.data : null;
  const summary = records?.source === "current" ? records.summary : null;

  function refresh(row: StockReceiptDetail, message: string) {
    setNotice(message);
    setSelected(row.receipt_id);
    setEditor(null);
    list.reload();
    detail.reload();
  }

  const detailPane = selected !== null ? (
    <DetailPaneShell
      headingId={detailHeadingId}
      headingRef={detailHeadingRef}
      ariaLabel="Chi tiết phiếu nhập"
      headerClassName={alignedPaneHeaderClass}
      title={`Phiếu nhập kho PN-${selected}`}
      subtitle={current ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 tabular-nums">
          <span>Lập phiếu lúc {formatVietnamTimestamp(current.created_at)}</span>
          <span className="font-semibold text-[#1A4280]">{current.lines.length} dòng vật tư</span>
        </div>
      ) : undefined}
      statusBadge={current ? <Pill color={colors[current.status]}>{labels[current.status]}</Pill> : undefined}
      actions={current?.status === "Posted" ? (
        <Button type="button" variant="outline" size="sm" onClick={() => window.print()}>
          <Printer aria-hidden="true" className="size-4 text-[#2458A6]" /> In chứng từ
        </Button>
      ) : role === "HRMgr" && current?.status === "Draft" ? (
        <Button type="button" variant="outline" size="sm" className="text-[#C62828] hover:bg-[#FFEBEE] hover:text-[#C62828]"
          onClick={() => setRemoving(current)}>Xóa</Button>
      ) : undefined}
      onClose={() => closeDetail()}
      leadingContent={
        <section aria-label="Danh sách vật tư nhập kho" className="px-3 pt-4 sm:px-4 xl:px-0 xl:pt-0 print:px-0">
          <h3 className="mb-3 text-base font-bold text-[#263449] xl:sr-only">Danh sách vật tư</h3>
          {detail.state.phase === "loading" ? (
            <div className="rounded-[8px] border border-[#D8E2EF] bg-[#F3F6FB] p-4 xl:m-4">
              <SkeletonRows />
            </div>
          ) : detail.state.phase === "error" || !current ? (
            <div className="xl:m-4">
              <Notice
                tone="danger"
                title="Không tải được chi tiết phiếu"
                action={<Button type="button" variant="outline" onClick={detail.reload}>Thử lại</Button>}
              />
            </div>
          ) : (
            <ReceiptItemsSection receipt={current} />
          )}
        </section>
      }
    >
      {current && (
        <ReceiptDetailBody
          key={`${current.receipt_id}:${current.version}`}
          receipt={current}
          role={role}
          onError={explain}
          onEdit={() => setEditor({ receipt: current })}
          onChanged={refresh}
        />
      )}
    </DetailPaneShell>
  ) : null;

  return (
    <div className="space-y-4">
      <div className={cn("space-y-4 print:hidden", selected !== null && "hidden xl:block")}>
        <BackLink href="/staff/supplies">Về kho vật tư</BackLink>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold text-[#263449]">Phiếu nhập kho</h1>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => setAddingSupplier(true)}>Thêm nhà cung cấp</Button>
            {role === "HRMgr" && <Button ref={createButton} type="button" variant="brand" onClick={() => setEditor({})}>Lập phiếu nhập</Button>}
          </div>
        </div>
        <p className="text-sm text-[#3D4E66]">
          {role === "HRMgr"
            ? "Chọn vật tư, nhập số lượng rồi gửi Admin duyệt."
            : "Duyệt phiếu để ghi nhập kho và lập chứng từ."}
        </p>
        {source === "current" && <div role="group" aria-label="Tóm tắt phiếu nhập" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <StatTile label="Chờ duyệt" value={summary?.Pending ?? null} loading={list.state.phase === "loading"} />
          <StatTile label="Cần bổ sung" value={summary?.Returned ?? null} tone={summary?.Returned ? "danger" : undefined} loading={list.state.phase === "loading"} />
          <StatTile label="Đã nhập kho" value={summary?.Posted ?? null} tone="success" loading={list.state.phase === "loading"} />
          <StatTile label="Nháp" value={summary?.Draft ?? null} loading={list.state.phase === "loading"} />
        </div>}
      </div>
      <MasterDetailSplit detail={detailPane} onClose={() => closeDetail()} closeDisabled={Boolean(editor || addingSupplier || removing)} toolbar={(
        <>
          <FilterBar label="Lọc phiếu nhập kho" onApply={() => {
            setSource(draft.source);
            setStatus(draft.status);
            setSupplierId(draft.supplierId);
            setPage(1);
            closeDetail(false);
            setNotice("");
          }} onReset={() => {
            setDraft({ source: "current", status: "", supplierId: "" });
            setSource("current");
            setStatus("");
            setSupplierId("");
            setPage(1);
            closeDetail(false);
          }}>
            <FilterSelect id="receipt-source" label="Sổ phiếu" value={draft.source}
              onChange={event => setDraft({ ...draft, source: event.target.value as typeof source })}
              options={[{ value: "current", label: "Phiếu nhập và chứng từ" }, { value: "legacy", label: "Nhập kho trước đây" }]} />
            {draft.source === "current" && <FilterSelect id="receipt-status" label="Trạng thái" value={draft.status}
              onChange={event => setDraft({ ...draft, status: event.target.value as typeof status })}
              options={[{ value: "", label: "Tất cả" }, ...stockReceiptStatuses.map(value => ({ value, label: labels[value] }))]} />}
            {draft.source === "current" && <FilterSelect id="receipt-supplier-filter" label="Nhà cung cấp" value={draft.supplierId}
              onChange={event => setDraft({ ...draft, supplierId: event.target.value })}
              options={[{ value: "", label: "Tất cả nhà cung cấp" }, ...(suppliers.state.phase === "ready" ? suppliers.state.data : []).map(s => ({ value: String(s.supplier_id), label: s.name }))]} />}
          </FilterBar>
          {suppliers.state.phase === "error" && <Notice tone="danger" title="Không tải được nhà cung cấp"
            action={<Button type="button" variant="outline" onClick={suppliers.reload}>Thử lại</Button>} />}
          {notice && <p role="status" className="text-sm font-semibold text-[#186734]">{notice}</p>}
        </>
      )}>
        <section aria-label="Danh sách phiếu nhập" className="min-w-0 rounded-[8px] border border-[#D8E2EF] bg-white print:hidden">
          <div className={cn(
            "flex items-center justify-between gap-2 rounded-t-[8px] border-b border-[#D8E2EF] bg-[#E8EEF8] px-3 py-3 text-[#1A4280]",
            compact && alignedPaneHeaderClass,
          )}>
            <h2 className="text-sm font-bold">
              {source === "legacy" ? "Lịch sử nhập kho trước đây" : "Danh sách phiếu nhập"}
            </h2>
            {records && (
              <p role="status" className="text-xs font-medium tabular-nums text-[#3D4E66]">
                {records.page.pagination.totalItems} {source === "legacy" ? "giao dịch" : "phiếu"}
              </p>
            )}
          </div>
          {list.state.phase === "loading" && <div className="p-3 sm:p-4"><SkeletonRows /></div>}
          {list.state.phase === "error" && (
            <div className="p-3 sm:p-4">
              <Notice tone="danger" title="Không tải được phiếu nhập"
                action={<Button type="button" variant="outline" onClick={list.reload}>Thử lại</Button>} />
            </div>
          )}
          {records && <>
            {records.page.items.length === 0 && <div className="space-y-3 px-3 py-8 text-center text-sm text-[#3D4E66]">
              <p>{records.source === "legacy" ? "Chưa có giao dịch nhập kho trước đây trong phạm vi của bạn."
                : status ? "Chưa có phiếu ở trạng thái đã chọn." : "Chưa có phiếu nhập nào."}</p>
              {records.source === "current" && !status && <Button type="button" variant="outline"
                onClick={() => { setSource("legacy"); setDraft({ ...draft, source: "legacy" }); setPage(1); closeDetail(false); }}>Xem nhập kho trước đây</Button>}
            </div>}
            {records.source === "current" && records.page.items.length > 0 && (
              <div role="region" aria-label="Bảng phiếu nhập và chứng từ" tabIndex={0} className="relative overflow-x-auto rounded-b-[8px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2458A6]">
                <table className="w-full table-fixed border-separate border-spacing-0 text-left text-sm [&_tbody_tr:not(:last-child)>*]:border-b [&_tbody_tr>*]:border-[#E8EEF8]"
                  style={compact ? undefined : { minWidth: 780 + receiptColumns.addedWidth }}>
                  <colgroup>
                    <col className={compact ? "w-[20%]" : undefined} style={compact ? undefined : { width: receiptColumns.widths.receipt }} />
                    <col className={compact ? "w-[22%]" : undefined} style={compact ? undefined : { width: receiptColumns.widths.created }} />
                    {!compact && <col className="w-[15%]" />}
                    <col />
                    <col className={compact ? "w-[27%]" : "w-32"} />
                    {!compact && <col className="w-32" />}
                  </colgroup>
                  <thead className="bg-[#1A4280] text-xs font-semibold text-white">
                    <tr className={compact ? alignedColumnHeaderClass : undefined}>
                      <th scope="col" className="sticky left-0 z-20 whitespace-nowrap border-b border-r border-[#2E5CA5] bg-[#1A4280] px-2.5 py-2.5">Mã phiếu
                        {!compact && receiptColumns.handle("receipt", "Mã phiếu")}
                      </th>
                      <th scope="col" className="relative border-b border-[#163669] px-2 py-2.5 pr-4">Lập phiếu lúc
                        {!compact && receiptColumns.handle("created", "Lập phiếu lúc")}
                      </th>
                      {!compact && <th scope="col" className="border-b border-[#163669] px-2.5 py-2.5">Người lập</th>}
                      <th scope="col" className="border-b border-[#163669] px-2.5 py-2.5">Nhà cung cấp</th>
                      <th scope="col" className="border-b border-[#163669] px-2.5 py-2.5 text-right">{compact ? "Tổng tiền & trạng thái" : "Tổng tiền"}</th>
                      {!compact && <th scope="col" className="border-b border-[#163669] px-2.5 py-2.5 text-center">Trạng thái</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {records.page.items.map(row => {
                      const isSelected = selected === row.receipt_id;
                      return (
                        <tr
                          key={row.receipt_id}
                          onClick={openRecordFromRow}
                          className={cn(
                            recordRowClass,
                            isSelected ? "bg-[#E8EEF8] hover:bg-[#E8EEF8]" : "bg-white even:bg-[#F7FAFE] hover:bg-[#EEF4FC]",
                          )}
                        >
                          <th scope="row" className="sticky left-0 z-10 border-r border-[#E8EEF8] bg-inherit px-2.5 py-2.5 text-left align-top font-normal">
                            <button
                              type="button"
                              data-record
                              aria-pressed={isSelected}
                              onClick={() => openDetail(row.receipt_id)}
                              className="font-mono font-bold text-[#2458A6] underline-offset-4 hover:text-[#1A4280] hover:underline"
                            >
                              PN-{row.receipt_id}
                            </button>
                            {compact && <p className="mt-0.5 wrap-anywhere text-xs text-[#3D4E66]">{row.author_name}</p>}
                          </th>
                          <td className="px-2 py-2.5 align-top">
                            <VietnamTimeCell iso={row.created_at} emphasize className={compact ? undefined : "flex-nowrap"} />
                          </td>
                          {!compact && <td className="wrap-anywhere px-2.5 py-2.5 align-top text-xs text-[#3D4E66]">{row.author_name}</td>}
                          <td className="wrap-anywhere px-2.5 py-2.5 align-top">
                            <p className="font-semibold text-[#263449]">{row.supplier_name ?? "Chưa gắn nhà cung cấp"}</p>
                          </td>
                          <td className="px-2.5 py-2.5 text-right align-top">
                            <p className="whitespace-nowrap text-xs font-semibold tabular-nums text-[#263449] 2xl:text-sm">
                              {formatMoney(row.invoice_total)}
                            </p>
                            {compact && <div className="mt-1 flex justify-end">
                              <Pill color={colors[row.status]}>{labels[row.status]}</Pill>
                            </div>}
                          </td>
                          {!compact && <td className="px-2.5 py-2.5 text-center align-top"><Pill color={colors[row.status]}>{labels[row.status]}</Pill></td>}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {records.source === "legacy" && records.page.items.length > 0 && (
              <div>
                <p className="border-b border-[#D8E2EF] bg-[#F3F6FB] px-3 py-2 text-xs text-[#3D4E66]">Giao dịch cũ có thể chưa lưu đơn giá nhập.</p>
                <div role="region" aria-label="Bảng nhập kho trước đây" tabIndex={0} className="relative overflow-x-auto rounded-b-[8px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2458A6]">
                  <table className="w-full min-w-[480px] border-separate border-spacing-0 text-left text-sm [&_tbody_tr:not(:last-child)>*]:border-b [&_tbody_tr>*]:border-[#E8EEF8]">
                    <thead className="bg-[#1A4280] text-xs font-semibold text-white">
                      <tr>
                        <th scope="col" className="border-b border-[#163669] px-2.5 py-2.5">Mã GD</th>
                        <th scope="col" className="border-b border-[#163669] px-2.5 py-2.5">Nhập kho lúc</th>
                        <th scope="col" className="border-b border-[#163669] px-2.5 py-2.5">Vật tư &amp; ghi chú</th>
                        <th scope="col" className="border-b border-[#163669] px-2.5 py-2.5 text-right">Số lượng &amp; giá trị</th>
                      </tr>
                    </thead>
                    <tbody>
                      {records.page.items.map(row => (
                        <tr key={row.txn_id} className="bg-white even:bg-[#F7FAFE]">
                          <th scope="row" className="whitespace-nowrap px-2.5 py-2.5 align-top font-mono font-semibold text-[#263449]">#{row.txn_id}</th>
                          <td className="px-2.5 py-2.5 align-top"><VietnamTimeCell iso={row.created_at} emphasize /></td>
                          <td className="wrap-anywhere px-2.5 py-2.5 align-top">
                            <p className="font-semibold text-[#263449]">{row.item_name}</p>
                            {row.note && <p className="mt-0.5 text-xs text-[#3D4E66]">{row.note}</p>}
                          </td>
                          <td className="px-2.5 py-2.5 text-right align-top tabular-nums text-[#263449]">
                            <p className="font-semibold">{row.quantity} {row.unit}</p>
                            <p className="mt-0.5 text-xs text-[#3D4E66]">
                              {row.unit_cost === null ? "Chưa lưu giá nhập" : `Đơn giá ${formatMoney(row.unit_cost)} · ${formatMoney(BigInt(row.quantity) * BigInt(row.unit_cost))}`}
                            </p>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>}
        </section>
        {records && (
          <Pagination label="Phân trang phiếu nhập" noun={source === "legacy" ? "giao dịch nhập" : "phiếu nhập"} {...records.page.pagination} onChange={nextPage => { closeDetail(false); setPage(nextPage); }} />
        )}
      </MasterDetailSplit>
      {editor && <StockReceiptEditor receipt={editor.receipt} onClose={() => setEditor(null)} onError={explain}
        onSaved={row => { setSource("current"); setStatus(""); setPage(1); refresh(row, "Đã lưu phiếu nhập."); }} />}
      {addingSupplier && <SupplierDialog onClose={() => setAddingSupplier(false)} onSaved={() => {
        setAddingSupplier(false); suppliers.reload(); setNotice("Đã thêm nhà cung cấp.");
      }} />}
      {removing && <RemoveWarehouseRecordDialog title="Xóa phiếu nhập"
        description={`Xóa phiếu nháp PN-${removing.receipt_id}?`}
        conflictMessage="Phiếu vừa đổi trạng thái. Chỉ có thể xóa phiếu đang ở trạng thái Nháp."
        onClose={() => setRemoving(null)} onRemove={async () => {
          try {
            await request(`${endpoint}/${removing.receipt_id}`, undefined, undefined, "DELETE");
          } catch (error) {
            if (error instanceof AccountClientError && error.status === 401) setRevoked(true);
            throw error;
          }
          setNotice(`Đã xóa phiếu PN-${removing.receipt_id}.`);
          setRemoving(null);
          closeDetail(false);
          if (page > 1 && records?.page.items.length === 1) setPage(page - 1);
          list.reload();
          requestAnimationFrame(() => createButton.current?.focus({ preventScroll: true }));
        }} />}
    </div>
  );
}

function ReceiptItemsSection({ receipt }: { receipt: StockReceiptDetail }) {
  const linesSubtotal = receipt.lines.reduce(
    (sum, line) => sum + BigInt(line.unit_cost) * BigInt(line.quantity),
    BigInt(0),
  );
  const hasAdjustment = receipt.adjustment !== "0";

  return (
    <div className="@container rounded-[8px] border border-[#D8E2EF] xl:rounded-none xl:border-x-0 xl:border-t-0">
      <table role="table" aria-label="Dòng vật tư nhập kho" className="block w-full border-separate border-spacing-0 text-left text-sm @sm:table">
        <thead role="rowgroup" className="sr-only @sm:not-sr-only @sm:table-header-group">
          <tr role="row" className={cn("bg-[#1A4280] text-xs font-semibold text-white [&>th]:border-b [&>th]:border-[#163669] [&>th]:px-2.5 [&>th]:py-2.5", alignedColumnHeaderClass)}>
            <th role="columnheader" scope="col" className="rounded-tl-[7px] xl:rounded-none">Vật tư</th>
            <th role="columnheader" scope="col" className="text-right">Số lượng</th>
            <th role="columnheader" scope="col" className="text-right">Đơn giá</th>
            <th role="columnheader" scope="col" className="rounded-tr-[7px] text-right xl:rounded-none">Thành tiền</th>
          </tr>
        </thead>
        <tbody role="rowgroup" className="block @sm:table-row-group">
          {receipt.lines.map(line => {
            const lineTotal = BigInt(line.unit_cost) * BigInt(line.quantity);
            return (
              <tr
                key={line.item_id}
                role="row"
                className="grid grid-cols-2 gap-x-3 gap-y-2 bg-white px-3 py-3 even:bg-[#F7FAFE] not-last:border-b not-last:border-[#E8EEF8] @sm:table-row @sm:[&>td]:px-2.5 @sm:[&>td]:py-2.5 @sm:[&>th]:px-2.5 @sm:[&>th]:py-2.5 @sm:not-last:[&>td]:border-b @sm:not-last:[&>th]:border-b @sm:not-last:[&>td]:border-[#E8EEF8] @sm:not-last:[&>th]:border-[#E8EEF8] print:break-inside-avoid"
              >
                <th role="cell" scope="row" className="col-span-2 min-w-0 wrap-anywhere text-left font-semibold text-[#263449] @sm:font-medium">
                  {line.item_name}
                </th>
                <td role="cell" className="text-left align-top tabular-nums text-[#263449] @sm:text-right @sm:whitespace-nowrap">
                  <span className="block text-xs font-normal text-[#3D4E66] @sm:sr-only">Số lượng</span>
                  <span>{line.quantity} {line.unit}</span>
                </td>
                <td role="cell" className="text-right align-top tabular-nums text-[#263449] @sm:whitespace-nowrap">
                  <span className="block text-xs font-normal text-[#3D4E66] @sm:sr-only">Đơn giá</span>
                  <span>{formatMoney(line.unit_cost)}</span>
                </td>
                <td role="cell" className="col-span-2 flex items-baseline justify-between gap-2 border-t border-[#E8EEF8] pt-2 text-right font-semibold tabular-nums text-[#263449] @sm:table-cell @sm:border-t-0 @sm:pt-2.5 @sm:whitespace-nowrap">
                  <span className="text-xs font-normal text-[#3D4E66] @sm:sr-only">Thành tiền</span>
                  <span>{formatMoney(lineTotal)}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <dl className="space-y-2 border-t border-[#D8E2EF] bg-[#F3F6FB] px-3 py-3 text-sm text-[#263449] sm:px-4">
        {hasAdjustment && (
          <>
            <div className="flex flex-wrap justify-between gap-x-3">
              <dt className="text-[#3D4E66]">Tiền hàng</dt>
              <dd className="tabular-nums font-medium">{formatMoney(linesSubtotal)}</dd>
            </div>
            <div className="flex flex-wrap justify-between gap-x-3">
              <dt className="text-[#3D4E66]">Điều chỉnh</dt>
              <dd className="tabular-nums font-medium">{formatMoney(receipt.adjustment)}</dd>
            </div>
          </>
        )}
        <div className="flex flex-wrap justify-between gap-x-3 font-bold text-[#1A4280]">
          <dt>Tổng chứng từ</dt>
          <dd className="tabular-nums">{formatMoney(receipt.invoice_total)}</dd>
        </div>
      </dl>
    </div>
  );
}

function ReceiptDetailBody({ receipt, role, onError, onEdit, onChanged }: {
  receipt: StockReceiptDetail; role: ReceiptRole; onError: (error: unknown) => string;
  onEdit: () => void; onChanged: (row: StockReceiptDetail, message: string) => void;
}) {
  const [returning, setReturning] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const canEdit = role === "HRMgr" && (receipt.status === "Draft" || receipt.status === "Returned");
  const canReview = role === "Admin" && receipt.status === "Pending";

  async function move(action: "submit" | "approve" | "return") {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const data = await request<StockReceiptDetail>(`${endpoint}/${receipt.receipt_id}`, undefined,
        { action, version: receipt.version, ...(action === "return" ? { reason } : {}) }, "POST");
      onChanged(data, { submit: "Đã gửi phiếu để Admin duyệt.", approve: "Đã ghi nhập kho và lập chứng từ.", return: "Đã trả phiếu về bổ sung." }[action]);
    } catch (cause) {
      setError(onError(cause));
    } finally { setBusy(false); }
  }

  return (
    <div className="space-y-4">
      <section aria-label="Chứng từ và lịch sử" className="@container space-y-3 rounded-[8px] border border-[#D8E2EF] bg-[#F3F6FB]/75 p-3.5 print:bg-white">
        <h3 className="text-sm font-bold text-[#263449]">Chứng từ và lịch sử</h3>
        <dl className="grid gap-3 text-sm @sm:grid-cols-2">
          {[
            ["Nhà cung cấp", receipt.supplier_name],
            ["Mã số thuế", receipt.supplier_tax_id],
            ["Người lập", receipt.author_name],
            ["Người duyệt / trả", receipt.reviewer_name],
            ["Lập phiếu lúc", formatVietnamTimestamp(receipt.created_at)],
            ["Nhập kho lúc", receipt.posted_at ? formatVietnamTimestamp(receipt.posted_at) : null],
            ["Ghi chi lúc", receipt.simulated_paid_at ? formatVietnamTimestamp(receipt.simulated_paid_at) : null],
            ["Ghi chú", receipt.note === "Giao dịch mua và thanh toán mô phỏng trên Supabase dev; giá tham khảo." ? null : receipt.note],
          ].map(([label, value]) => value && (
            <div key={label} className="min-w-0">
              <dt className="text-xs font-medium text-[#3D4E66]">{label}</dt>
              <dd className="mt-0.5 wrap-anywhere font-semibold tabular-nums text-[#263449]">{value}</dd>
            </div>
          ))}
        </dl>
        {receipt.review_note && <Notice tone="info" title="Lý do trả phiếu">{receipt.review_note}</Notice>}
      </section>

      {(canEdit || canReview || error || returning) && (
        <div className="space-y-3 print:hidden">
          {error && <p role="alert" className="text-sm text-[#C62828]">{error}</p>}
          {returning && <TextAreaField id="receipt-return-reason" label="Lý do trả phiếu" value={reason} onChange={setReason} maxLength={500} />}
          <div className="flex flex-wrap gap-2">
            {canEdit && <>
              <Button type="button" variant="outline" disabled={busy} onClick={onEdit}>Sửa phiếu</Button>
              <Button type="button" variant="brand" isLoading={busy} onClick={() => void move("submit")}>Gửi duyệt</Button>
            </>}
            {canReview && (returning ? <>
              <Button type="button" variant="outline" disabled={busy} onClick={() => setReturning(false)}>Quay lại</Button>
              <Button type="button" variant="brand" isLoading={busy} disabled={reason.trim().length < 3}
                onClick={() => void move("return")}>Gửi yêu cầu bổ sung</Button>
            </> : <>
              <Button type="button" variant="outline" disabled={busy} onClick={() => setReturning(true)}>Trả về bổ sung</Button>
              <Button type="button" variant="brand" isLoading={busy} onClick={() => void move("approve")}>Duyệt và ghi nhập kho</Button>
            </>)}
          </div>
        </div>
      )}
    </div>
  );
}
