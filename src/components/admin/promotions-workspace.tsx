"use client";

import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, ChevronRight, Plus, Search, TicketPercent, Users } from "lucide-react";
import type { Page } from "@/schemas/catalog";
import { promotionTypes, type PromotionRow } from "@/schemas/promotions";
import { Button } from "@/components/ui/button";
import { filterControlClass, filterToolbarClass } from "@/components/ui/filter-toolbar";
import { DetailPaneShell, MasterDetailSplit } from "@/components/ui/master-detail-split";
import { Pagination } from "@/components/ui/pagination";
import { openRecordFromRow, recordRowClass } from "@/components/ui/record-activation";
import { FarePromotionEditor } from "./fare-promotion-editor";
import { VoucherPromotionEditor } from "./voucher-promotion-editor";

const kinds = {
  sale: { name: "Giảm giá tuyến", hint: "Đặt giá ưu đãi cho tuyến trong một khoảng thời gian.", icon: CalendarDays },
  group: { name: "Giảm theo số ghế", hint: "Giảm theo số ghế khách mua cùng đơn.", icon: Users },
  voucher: { name: "Voucher", hint: "Tạo mã khách nhập khi thanh toán.", icon: TicketPercent },
};
const states = {
  active: "Đang áp dụng",
  upcoming: "Chưa bắt đầu",
  expired: "Đã kết thúc",
  paused: "Tạm dừng",
  exhausted: "Hết lượt",
  unavailable: "Không khả dụng",
};
type Editor = { kind: keyof typeof kinds; id?: number };
const cell = "px-3 py-3 align-top";
const pagePath = "/admin/promotions";

export function PromotionsWorkspace({ data, filters, initialEdit }: {
  data: Page<PromotionRow>; filters: string; initialEdit?: Editor;
}) {
  const router = useRouter();
  const [editor, setEditor] = useState<Editor | "choose" | undefined>(initialEdit);
  const [busy, setBusy] = useState(false);
  const [navigating, startNavigation] = useTransition();
  const [notice, setNotice] = useState("");
  const trigger = useRef<HTMLButtonElement | null>(null);
  const create = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const headingId = useId();
  const params = new URLSearchParams(filters);
  const disabled = busy || navigating;
  const hasFilters = params.has("q") || params.has("type") || params.has("status");
  const extraCell = editor ? "hidden" : "hidden lg:table-cell";
  const editorKey = editor && editor !== "choose" ? `${editor.kind}:${editor.id ?? "new"}` : editor;

  useEffect(() => {
    if (editorKey) heading.current?.focus({ preventScroll: window.matchMedia("(min-width: 80rem)").matches });
  }, [editorKey]);

  function navigate(next: URLSearchParams) {
    const url = next.size ? `${pagePath}?${next}` : pagePath;
    startNavigation(() => router.push(url, { scroll: false }));
  }

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const next = new URLSearchParams();
    for (const key of ["q", "type", "status"]) {
      const value = String(values.get(key) ?? "").trim();
      if (value) next.set(key, value);
    }
    navigate(next);
  }

  function close(saved = false) {
    if (busy && !saved) return;
    setEditor(undefined);
    if (initialEdit) window.history.replaceState(null, "", filters ? `${pagePath}?${filters}` : pagePath);
    if (saved) {
      setNotice("Đã lưu khuyến mãi.");
      router.refresh();
    }
    requestAnimationFrame(() => (trigger.current?.isConnected ? trigger.current : create.current)?.focus());
  }

  const closeEditor = () => close();
  const formActions = { busy, setBusy, onClose: closeEditor, onSaved: () => close(true) };
  const detail = editor && (
    <DetailPaneShell headingId={headingId} headingRef={heading} onClose={closeEditor} closeDisabled={busy}
      title={editor === "choose" ? "Chọn loại khuyến mãi" : editor.kind === "voucher"
        ? (editor.id ? "Chi tiết voucher" : "Tạo voucher")
        : kinds[editor.kind].name}>
      {editor === "choose" ? (
        <div className="divide-y divide-[#D8E2EF]">
          {promotionTypes.map(kind => {
            const { name, hint, icon: Icon } = kinds[kind];
            return (
              <button key={kind} type="button" onClick={() => setEditor({ kind })}
                className="flex w-full cursor-pointer items-center gap-3 px-2 py-3 text-left hover:bg-[#F3F6FB] focus-visible:outline-2 focus-visible:outline-[#2458A6]">
                <Icon aria-hidden="true" className="size-5 shrink-0 text-[#2458A6]" />
                <span className="min-w-0 flex-1"><strong>{name}</strong><span className="block text-sm text-[#3D4E66]">{hint}</span></span>
                <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-[#3D4E66]" />
              </button>
            );
          })}
        </div>
      ) : editor.kind === "voucher" ? (
        <VoucherPromotionEditor key={editorKey} id={editor.id} {...formActions} />
      ) : (
        <FarePromotionEditor key={editorKey} kind={editor.kind} tripId={editor.id} {...formActions} />
      )}
    </DetailPaneShell>
  );

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-[#263449] sm:text-3xl">Khuyến mãi</h1>
        <Button ref={create} type="button" variant={editor ? "outline" : "brand"} disabled={disabled}
          className={editor ? "hidden xl:inline-flex" : undefined}
          onClick={event => {
            trigger.current = event.currentTarget;
            setNotice("");
            setEditor("choose");
          }}>
          <Plus aria-hidden="true" className="size-4" /> Tạo khuyến mãi
        </Button>
      </header>
      {notice && <p role="status" className="text-sm font-semibold text-forest-dark">{notice}</p>}
      <MasterDetailSplit detail={detail} onClose={closeEditor} closeDisabled={busy}>
        <form onSubmit={applyFilters} aria-label="Lọc khuyến mãi" className={filterToolbarClass}>
          <fieldset disabled={disabled} className="grid min-w-0 items-end gap-3 sm:grid-cols-2">
            <label className="grid min-w-0 gap-1 text-sm font-semibold sm:col-span-2">
              Tìm kiếm
              <input className={filterControlClass} type="search" name="q" maxLength={100}
                defaultValue={params.get("q") ?? ""} placeholder="Mã voucher hoặc tên tuyến" />
            </label>
            <label className="grid min-w-0 gap-1 text-sm font-semibold">
              Loại khuyến mãi
              <select name="type" className={filterControlClass} defaultValue={params.get("type") ?? ""}>
                <option value="">Tất cả loại</option>
                {promotionTypes.map(kind => <option key={kind} value={kind}>{kinds[kind].name}</option>)}
              </select>
            </label>
            <label className="grid min-w-0 gap-1 text-sm font-semibold">
              Trạng thái
              <select name="status" className={filterControlClass} defaultValue={params.get("status") ?? ""}>
                <option value="">Tất cả trạng thái</option>
                {Object.entries(states).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              <Button type="submit" variant="outline"><Search aria-hidden="true" className="size-4" /> Áp dụng</Button>
              {hasFilters && <Button type="button" variant="outline" onClick={() => navigate(new URLSearchParams())}>Xóa bộ lọc</Button>}
            </div>
          </fieldset>
        </form>

        <section aria-label="Danh sách khuyến mãi" className="min-w-0 rounded-[8px] border border-[#D8E2EF] bg-white">
          <div className="rounded-t-[8px] border-b border-[#D8E2EF] bg-[#E8EEF8] px-3 py-3 sm:px-4">
            <h2 className="text-sm font-bold text-[#1A4280]">{data.pagination.totalItems} khuyến mãi</h2>
          </div>
          {data.items.length ? (
            <table className="w-full text-left text-sm">
              <thead className="bg-[#1A4280] text-xs text-white">
                <tr>
                  <th scope="col" className={cell}>Khuyến mãi</th>
                  <th scope="col" className={`${cell} ${extraCell}`}>Loại</th>
                  <th scope="col" className={`${cell} ${extraCell}`}>Áp dụng cho</th>
                  <th scope="col" className={cell}>Trạng thái</th>
                  <th scope="col" className={`${cell} ${extraCell}`}>Hiệu lực</th>
                  <th scope="col" className={cell}><span className="sr-only">Thao tác</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D8E2EF]">
                {data.items.map(row => {
                  const selected = editor !== "choose" && editor?.kind === row.type && editor.id === row.id;
                  return (
                    <tr key={`${row.type}:${row.id}`} onClick={openRecordFromRow}
                      className={`${recordRowClass} ${selected ? "bg-[#E8EEF8] hover:bg-[#E8EEF8]" : ""}`}>
                      <th className={`${cell} wrap-anywhere`} scope="row">
                        {row.title}
                        <span className="block text-xs font-normal text-[#3D4E66]">{row.detail}</span>
                        <span className={`text-xs font-normal text-[#3D4E66] ${editor ? "block" : "block lg:hidden"}`}>{row.scope}</span>
                      </th>
                      <td className={`${cell} ${extraCell}`}>{kinds[row.type].name}</td>
                      <td className={`${cell} ${extraCell}`}>{row.scope}</td>
                      <td className={cell}>
                        <span className={`inline-block rounded-[5px] px-2 py-1 text-xs font-semibold ${row.status === "active"
                          ? "bg-[#E8F5E9] text-forest-dark" : "bg-[#F3F6FB] text-[#3D4E66]"}`}>{states[row.status]}</span>
                      </td>
                      <td className={`${cell} ${extraCell} text-[#3D4E66]`}>{row.period}</td>
                      <td className={`${cell} py-1 text-right`}>
                        <button type="button" data-record disabled={disabled} aria-expanded={selected}
                          aria-label={`Xem ${row.title} · ${row.scope}`}
                          onClick={event => {
                            trigger.current = event.currentTarget;
                            setNotice("");
                            setEditor({ kind: row.type, id: row.id });
                          }}
                          className="inline-flex min-h-10 cursor-pointer items-center rounded-[5px] px-1 font-semibold text-[#2458A6] underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-[#2458A6] disabled:opacity-50">
                          Xem
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <p className="p-4 text-sm text-[#3D4E66]">{hasFilters ? "Không tìm thấy khuyến mãi phù hợp." : "Chưa có khuyến mãi trên trang này."}</p>
          )}
          <Pagination {...data.pagination} noun="khuyến mãi" label="Phân trang khuyến mãi" disabled={disabled}
            onChange={page => {
              params.set("page", String(Math.min(page, Math.max(1, data.pagination.totalPages))));
              navigate(params);
            }} />
        </section>
      </MasterDetailSplit>
    </div>
  );
}
