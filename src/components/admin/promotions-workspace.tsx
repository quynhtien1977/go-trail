"use client";

import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, ChevronRight, Plus, TicketPercent, Users } from "lucide-react";
import type { Page } from "@/schemas/catalog";
import { promotionTypes, type PromotionDetailQuery, type PromotionOrigin, type PromotionRow, type PromotionType } from "@/schemas/promotions";
import { Button } from "@/components/ui/button";
import { FilterActions, FilterSelect } from "@/components/ui/filter-actions";
import { filterControlClass, filterFieldClass, filterFieldsClass, filterToolbarClass } from "@/components/ui/filter-toolbar";
import { alignedColumnHeaderClass, alignedPaneHeaderClass, DetailPaneShell, MasterDetailSplit } from "@/components/ui/master-detail-split";
import { Pagination } from "@/components/ui/pagination";
import { openRecordFromRow, recordRowClass } from "@/components/ui/record-activation";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { formatVietnamDateTime } from "@/lib/catalog-client";
import { cn } from "@/lib/utils";
import { FarePromotionEditor } from "./fare-promotion-editor";
import { VoucherPromotionEditor } from "./voucher-promotion-editor";
import { PromotionConfigurationPanel, PromotionDetailTabsList, PromotionRecords } from "./promotion-record-detail";

const kinds = {
  sale: { name: "Giảm giá tuyến", hint: "Đặt giá ưu đãi cho tuyến trong một khoảng thời gian.", icon: CalendarDays },
  group: { name: "Giảm theo số ghế", hint: "Giảm theo số ghế khách mua cùng đơn.", icon: Users },
  voucher: { name: "Voucher", hint: "Tạo mã khách nhập khi thanh toán.", icon: TicketPercent },
};
const states: Record<PromotionRow["status"], string> = {
  active: "Đang áp dụng",
  upcoming: "Chưa bắt đầu",
  expired: "Đã kết thúc",
  paused: "Tạm dừng",
  exhausted: "Hết lượt",
  unavailable: "Không khả dụng",
};
const statusTones: Record<PromotionRow["status"], string> = {
  active: "bg-[#E8F5E9] text-[#186734]",
  upcoming: "bg-[#E8EEF8] text-[#2458A6]",
  paused: "bg-[#FFF8E1] text-[#8A5A00]",
  expired: "bg-[#F5F5F5] text-[#616161]",
  exhausted: "bg-[#F5F5F5] text-[#616161]",
  unavailable: "bg-[#F5F5F5] text-[#616161]",
};

function PromotionStatusBadge({ status }: { status: PromotionRow["status"] }) {
  return (
    <span className={cn("inline-block whitespace-nowrap rounded-[5px] px-2 py-1 text-xs font-semibold", statusTones[status])}>
      {states[status]}
    </span>
  );
}
type Editor = { kind: PromotionType; id?: number; source?: PromotionOrigin; title?: string; initialTab?: "configuration" };
const cell = "px-3 py-3 align-top";
const pagePath = "/admin/promotions";
const shortDateTime: Intl.DateTimeFormatOptions = { dateStyle: "short", timeStyle: "short" };

export function PromotionsWorkspace({ data, filters, initialEdit }: {
  data: Page<PromotionRow>; filters: string; initialEdit?: Editor;
}) {
  const router = useRouter();
  const [editor, setEditor] = useState<Editor | "choose" | undefined>(initialEdit);
  const [tabState, setTabState] = useState<{ key: string; tab: PromotionDetailQuery["tab"] }>({
    key: "",
    tab: "trips",
  });
  const [busy, setBusy] = useState(false);
  const [navigating, startNavigation] = useTransition();
  const [notice, setNotice] = useState("");
  const trigger = useRef<HTMLButtonElement | null>(null);
  const create = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const leftHeaderRef = useRef<HTMLDivElement>(null);
  const rightHeaderRef = useRef<HTMLElement>(null);
  const headingId = useId();
  const params = new URLSearchParams(filters);
  const disabled = busy || navigating;
  const hasFilters = params.has("q") || params.has("type") || params.has("status");
  const extraCell = editor ? "hidden" : "hidden lg:table-cell";
  const editorKey = editor && editor !== "choose" ? `${editor.source ?? "form"}:${editor.kind}:${editor.id ?? "new"}` : editor;
  const hasRecord = Boolean(editor && editor !== "choose" && editor.id && editor.source);
  const activeTab: PromotionDetailQuery["tab"] =
    editor && editor !== "choose" && tabState.key === editorKey
      ? tabState.tab
      : (editor && editor !== "choose" && editor.initialTab) || "trips";

  const activeRow = hasRecord && editor && editor !== "choose"
    ? data.items.find(item => item.source === editor.source && item.type === editor.kind && item.id === editor.id)
    : undefined;
  const detailTitle = editor === "choose"
    ? "Chọn loại khuyến mãi"
    : editor && (editor.title ?? activeRow?.title ?? (editor.kind === "voucher" && !editor.id
      ? "Tạo voucher"
      : !editor.source && editor.id ? "Giá và ưu đãi tuyến" : kinds[editor.kind].name));
  const detailSubtitle = editor === "choose"
    ? "Chọn hình thức ưu đãi phù hợp để thiết lập."
    : activeRow
      ? `${kinds[activeRow.type].name} · ${activeRow.scope} · ${activeRow.detail}`
      : editor && !editor.source && editor.id
        ? "Giá gốc, giảm giá tuyến, ưu đãi nhóm và voucher áp dụng cho tuyến."
        : editor ? kinds[editor.kind].hint : undefined;

  useEffect(() => {
    if (editorKey) heading.current?.focus({ preventScroll: window.matchMedia("(min-width: 80rem)").matches });
  }, [editorKey]);

  useEffect(() => {
    const left = leftHeaderRef.current;
    if (!left) return;
    const sync = () => {
      const right = rightHeaderRef.current;
      if (!hasRecord || !right || !window.matchMedia("(min-width: 80rem)").matches) {
        left.style.minHeight = "";
        return;
      }
      left.style.minHeight = `${Math.ceil(right.getBoundingClientRect().height)}px`;
    };
    sync();
    if (!hasRecord || !rightHeaderRef.current) return () => { left.style.minHeight = ""; };
    const observer = new ResizeObserver(sync);
    observer.observe(rightHeaderRef.current);
    window.addEventListener("resize", sync);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", sync);
    };
  }, [hasRecord, editorKey, activeTab, detailTitle, detailSubtitle]);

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
  function openCampaign(id: number, kind: PromotionType) {
    const program = data.items.find(item => item.source === "campaign" && item.id === id);
    setEditor({ id, kind, source: "campaign", title: program?.title, initialTab: "configuration" });
  }

  const recordProgram = editor && editor !== "choose" && editor.id && editor.source
    ? { id: editor.id, type: editor.kind, source: editor.source }
    : null;

  const detail = editor && (
    recordProgram ? (
      <Tabs
        key={editorKey}
        value={activeTab}
        onValueChange={value => {
          if (busy && value !== "configuration" && activeTab === "configuration") return;
          setTabState({ key: String(editorKey), tab: value as PromotionDetailQuery["tab"] });
        }}
        className="gap-0"
      >
        <DetailPaneShell
          headingId={headingId}
          headingRef={heading}
          headerRef={rightHeaderRef}
          onClose={closeEditor}
          closeDisabled={busy}
          headerClassName={alignedPaneHeaderClass}
          title={detailTitle}
          subtitle={detailSubtitle}
          statusBadge={activeRow && <PromotionStatusBadge status={activeRow.status} />}
          headerFooter={<PromotionDetailTabsList busy={busy} />}
          leadingContent={activeTab !== "configuration" ? (
            <>
              <TabsContent value="trips" className="mt-0">
                <PromotionRecords program={recordProgram} tab="trips" />
              </TabsContent>
              <TabsContent value="invoices" className="mt-0">
                <PromotionRecords program={recordProgram} tab="invoices" />
              </TabsContent>
            </>
          ) : undefined}
        >
          {activeTab === "configuration" ? (
            <TabsContent value="configuration" className="mt-0">
              <PromotionConfigurationPanel
                program={recordProgram}
                onOpenCampaign={id => openCampaign(id, recordProgram.type)}
                {...formActions}
              />
            </TabsContent>
          ) : null}
        </DetailPaneShell>
      </Tabs>
    ) : (
      <DetailPaneShell
        headingId={headingId}
        headingRef={heading}
        headerRef={rightHeaderRef}
        onClose={closeEditor}
        closeDisabled={busy}
        headerClassName={alignedPaneHeaderClass}
        title={detailTitle}
        subtitle={detailSubtitle}
      >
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
          <FarePromotionEditor
            key={editorKey}
            kind={editor.kind}
            tripId={editor.id}
            onOpenCampaign={(id, campKind) => openCampaign(id, campKind ?? editor.kind)}
            onOpenVoucher={(voucherId, code) => setEditor({ kind: "voucher", id: voucherId, source: "voucher", title: code })}
            {...formActions}
          />
        )}
      </DetailPaneShell>
    )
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
      <MasterDetailSplit detail={detail} onClose={closeEditor} closeDisabled={busy} toolbar={(
        <form key={filters} onSubmit={applyFilters} onReset={() => { if (hasFilters) navigate(new URLSearchParams()); }}
          role="search" aria-label="Lọc khuyến mãi" className={`${filterToolbarClass} space-y-3`}>
          <fieldset disabled={disabled} className={filterFieldsClass}>
            <label className={filterFieldClass}>
              Tìm kiếm
              <input className={filterControlClass} type="search" name="q" maxLength={100}
                defaultValue={params.get("q") ?? ""} placeholder="Tên chương trình, voucher hoặc tuyến" />
            </label>
            <FilterSelect label="Loại khuyến mãi" name="type" defaultValue={params.get("type") ?? ""}
              options={[{ value: "", label: "Tất cả loại" }, ...promotionTypes.map(value => ({ value, label: kinds[value].name }))]} />
            <FilterSelect label="Trạng thái" name="status" defaultValue={params.get("status") ?? ""}
              options={[{ value: "", label: "Tất cả trạng thái" }, ...Object.entries(states).map(([value, label]) => ({ value, label }))]} />
          </fieldset>
          <FilterActions disabled={disabled} />
        </form>
      )}>
        <section aria-label="Danh sách khuyến mãi" className="min-w-0 rounded-[8px] border border-[#D8E2EF] bg-white">
          <div
            ref={leftHeaderRef}
            className={cn(
              "flex flex-col justify-between gap-2 rounded-t-[8px] border-b border-[#D8E2EF] bg-[#E8EEF8] px-3 py-3 sm:px-4",
              hasRecord ? "xl:min-h-[8.25rem]" : editor ? alignedPaneHeaderClass : "",
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold tracking-tight text-[#1A4280]">Danh sách khuyến mãi</h2>
              <p className="text-xs font-medium text-[#3D4E66]">{data.pagination.totalItems} khuyến mãi</p>
            </div>
            {hasRecord && (
              <div className="hidden min-h-12 items-center justify-between gap-2 rounded-[8px] border border-[#D8E2EF] bg-white/80 px-3 py-1.5 text-xs text-[#3D4E66] xl:flex">
                <span>Hiển thị {data.items.length} chương trình trên trang</span>
                {activeRow && <span className="truncate font-semibold text-[#1A4280]">Đang xem: {activeRow.title}</span>}
              </div>
            )}
          </div>
          {data.items.length ? (
            <div className="overflow-x-auto rounded-b-[8px]">
              <table className={cn("w-full border-separate border-spacing-0 text-left text-sm", editor && "table-fixed")}>
                {editor && (
                  <colgroup>
                    <col />
                    <col className="w-[27%]" />
                    <col className="w-[26%]" />
                  </colgroup>
                )}
                <thead className="bg-[#1A4280] text-xs text-white">
                  <tr className={hasRecord ? alignedColumnHeaderClass : undefined}>
                    <th scope="col" className={cell}>Khuyến mãi</th>
                    <th scope="col" className={cell}>Thời gian</th>
                    <th scope="col" className={`${cell} ${extraCell}`}>Loại</th>
                    <th scope="col" className={`${cell} ${extraCell}`}>Áp dụng cho</th>
                    <th scope="col" className={`${cell} text-center`}>Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="[&_tr:not(:last-child)>*]:border-b [&_tr>*]:border-[#D8E2EF]">
                  {data.items.map(row => {
                    const selected = editor !== "choose" && editor?.source === row.source && editor.kind === row.type && editor.id === row.id;
                    return (
                      <tr key={`${row.source}:${row.type}:${row.id}`} onClick={openRecordFromRow}
                        className={cn(
                          recordRowClass,
                          selected ? "bg-[#E8EEF8] hover:bg-[#E8EEF8]" : "bg-white even:bg-[#F7FAFE] hover:bg-[#EEF4FC]",
                        )}>
                        <th className={`${cell} wrap-anywhere`} scope="row">
                          <button type="button" data-record disabled={disabled} aria-expanded={selected}
                            aria-label={`Xem ${row.title} · ${kinds[row.type].name}`}
                            onClick={event => {
                              trigger.current = event.currentTarget;
                              setNotice("");
                              setEditor({ kind: row.type, id: row.id, source: row.source, title: row.title });
                            }} className="cursor-pointer rounded-sm text-left font-semibold text-[#2458A6] underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2458A6] disabled:opacity-60">
                            {row.title}
                          </button>
                          <span className="block text-xs font-normal text-[#3D4E66]">{row.detail}</span>
                          <span className={`text-xs font-normal text-[#3D4E66] ${editor ? "block" : "block lg:hidden"}`}>{kinds[row.type].name}</span>
                        </th>
                        <td className={`${cell} text-xs text-[#3D4E66]`}>
                          {row.starts_at && <p>Từ <time dateTime={row.starts_at}>{formatVietnamDateTime(row.starts_at, shortDateTime)}</time></p>}
                          {row.ends_at && <p>Đến <time dateTime={row.ends_at}>{formatVietnamDateTime(row.ends_at, shortDateTime)}</time></p>}
                          {!row.starts_at && !row.ends_at && row.period}
                        </td>
                        <td className={`${cell} ${extraCell}`}>{kinds[row.type].name}</td>
                        <td className={`${cell} ${extraCell}`}>{row.scope}</td>
                        <td className={`${cell} text-center`}>
                          <PromotionStatusBadge status={row.status} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="px-3 py-6 text-sm text-[#3D4E66] sm:px-4">{hasFilters ? "Không tìm thấy khuyến mãi phù hợp." : "Chưa có khuyến mãi trên trang này."}</p>
          )}
        </section>
        <Pagination {...data.pagination} noun="khuyến mãi" label="Phân trang khuyến mãi" disabled={disabled}
          onChange={page => {
            params.set("page", String(Math.min(page, Math.max(1, data.pagination.totalPages))));
            navigate(params);
          }} />
      </MasterDetailSplit>
    </div>
  );
}
