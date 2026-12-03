"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { useId, useRef, useState, type FormEvent } from "react";
import { ChevronRight, Plus, Search } from "lucide-react";
import { buttonOutline, Notice, SkeletonRows } from "@/components/accounts/ui-parts";
import { DepartureStatusPill, departureStatusOptions, SelectField } from "@/components/staff-ops/shared";
import { Pagination } from "@/components/ui/pagination";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { filterControlClass, filterToolbarClass } from "@/components/ui/filter-toolbar";
import { DetailPaneShell, MasterDetailSplit } from "@/components/ui/master-detail-split";
import { openRecordFromRow, recordRowClass } from "@/components/ui/record-activation";
import { VietnamTimeCell } from "@/components/ui/vietnam-time-cell";
import { useLoad } from "@/components/accounts/use-load";
import { request, AccountClientError } from "@/lib/customer-account-ui";
import { formatMoney, parseVnd } from "@/lib/admin-insights-ui";
import { formatVietnamTimestamp } from "@/lib/vietnam-time";
import { generateSupplyIdempotencyKey } from "@/lib/supply-ui";
import { cn } from "@/lib/utils";
import type { Page } from "@/schemas/catalog";
import { createExpenseSchema, type DepartureExpenseDto, type DepartureExpensesDto } from "@/schemas/expense";
import type { DepartureOptionDto } from "@/schemas/departure";

const labels = { Staff: "Thù lao nhân sự", Fuel: "Nhiên liệu", Toll: "Phí cầu đường", Other: "Chi phí chuyến khác" } as const;
const manualExpenseTypes = ["Fuel", "Toll", "Other"] as const;
const endpoint = "/api/admin/departure-costs";
const emptyFilters = { q: "", year: "", status: "" };
const initialFilters = { ...emptyFilters, status: "Ended" };
const tableHeading = "bg-[#1A4280] text-left text-xs font-semibold text-white";
const focusClass = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2458A6]";

function expenseAmount(value: FormDataEntryValue | null) {
  const amount = String(value ?? "").trim();
  return /^[1-9]\d{0,2}(\.\d{3})+$/.test(amount) ? amount.replaceAll(".", "") : amount;
}

export function DepartureExpenseWorkspace() {
  const session = useSession();
  if (session.status === "loading") return <p role="status" className="text-sm text-neutral-600">Đang kiểm tra phiên…</p>;
  const actor = session.data?.user;
  if (session.status !== "authenticated" || !actor) return <ExpenseSignIn />;
  if (actor.role !== "Admin") return <Notice tone="danger" title="Chi phí chỉ dành cho quản trị viên" />;
  return <ExpenseView key={`${actor.user_id}:${actor.auth_version}`} />;
}

function ExpenseSignIn() {
  return <Notice tone="danger" title="Phiên đăng nhập đã kết thúc"
    action={<Link className={buttonOutline} href="/staff/login?callbackUrl=/admin/expenses">Đăng nhập lại</Link>} />;
}

function ExpenseView() {
  const [departure, setDeparture] = useState<DepartureOptionDto | null>(null);
  const [filters, setFilters] = useState(initialFilters);
  const [draft, setDraft] = useState(initialFilters);
  const [page, setPage] = useState(1);
  const [revoked, setRevoked] = useState(false);
  const [writing, setWriting] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const entryTrigger = useRef<HTMLButtonElement>(null);
  const headingId = useId();
  const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric" }).format());
  const query = new URLSearchParams({ page: String(page), pageSize: "12" });
  if (filters.q) query.set("q", filters.q);
  if (filters.year) query.set("year", filters.year);
  if (filters.status) query.set("status", filters.status);
  const trips = useLoad<Page<DepartureOptionDto>>(query.toString(), async signal => {
    try {
      return await request(`/api/staff/departures?${query}`, signal);
    } catch (error) {
      if (!signal.aborted && error instanceof AccountClientError && error.status === 401) setRevoked(true);
      throw error;
    }
  });
  const data = trips.state.phase === "ready" ? trips.state.data : null;

  function showDeparture(item: DepartureOptionDto, trigger: HTMLButtonElement) {
    if (writing || item.departure_id === departure?.departure_id) return;
    entryTrigger.current = trigger;
    setDeparture(item);
    requestAnimationFrame(() => detailHeading.current?.focus());
  }

  function closeDeparture() {
    if (writing) return;
    setDeparture(null);
    requestAnimationFrame(() => {
      if (entryTrigger.current?.isConnected) entryTrigger.current.focus();
      else searchRef.current?.focus();
    });
  }

  function applyFilters(next: typeof emptyFilters) {
    if (writing) return;
    setFilters({ ...next, q: next.q.trim() });
    setPage(1);
    setDeparture(null);
  }

  if (revoked) return <ExpenseSignIn />;
  const detail = departure && (
    <DetailPaneShell headingId={headingId} headingRef={detailHeading} title={departure.trip_name}
      subtitle={<div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span>Chuyến #{departure.departure_id}</span>
        <VietnamTimeCell iso={departure.departure_date} />
      </div>}
      statusBadge={<DepartureStatusPill status={departure.status} />}
      onClose={closeDeparture}>
      <TripExpenses key={departure.departure_id} departure={departure}
        onUnauthorized={() => setRevoked(true)} onWritingChange={setWriting} />
    </DetailPaneShell>
  );
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#263449]">Chi phí vận hành</h1>
          <p className="mt-1 text-sm text-[#3D4E66]">
            Chọn chuyến đã kết thúc để đối chiếu và bổ sung khoản chi phát sinh.
          </p>
        </div>
        <Link href="/admin/statistics#staff-fees" className={buttonOutline}>
          Báo cáo thù lao theo kỳ
        </Link>
      </div>
      <MasterDetailSplit detail={detail} onClose={closeDeparture} closeDisabled={writing}>
        <form role="search" aria-label="Tìm chuyến để xem chi phí"
          onSubmit={event => { event.preventDefault(); applyFilters(draft); }}
          className={cn(filterToolbarClass, "grid items-end gap-3 sm:grid-cols-2",
            !departure && "xl:grid-cols-[minmax(0,1fr)_8.5rem_minmax(11rem,0.55fr)_auto]")}>
          <label className={cn("grid min-w-0 gap-1.5 text-sm font-semibold text-[#263449] sm:col-span-2", !departure && "xl:col-span-1")}>
            Tên tuyến hoặc mã chuyến
            <Input ref={searchRef} type="search" maxLength={100} value={draft.q} disabled={writing}
              onChange={event => setDraft({ ...draft, q: event.target.value })}
              placeholder="Ví dụ Chư Bluk hoặc #189" className={filterControlClass} />
          </label>
          <SelectField id="expense-year" label="Năm khởi hành" value={draft.year} disabled={writing}
            onChange={next => setDraft({ ...draft, year: next })}
            options={[{ value: "", label: "Tất cả năm" }, ...[year + 1, year, year - 1, year - 2].map(value => ({
              value: String(value), label: String(value),
            }))]} />
          <SelectField id="expense-status" label="Trạng thái chuyến" value={draft.status} disabled={writing}
            onChange={status => setDraft({ ...draft, status })} options={departureStatusOptions} />
          <div className={cn("flex flex-wrap gap-2 sm:col-span-2", !departure && "xl:col-span-1")}>
            <Button type="submit" variant="brand" className="min-h-11" disabled={writing}>
              <Search aria-hidden="true" className="size-4" /> Tìm chuyến
            </Button>
            <Button type="button" variant="outline" className="min-h-11"
              disabled={writing || ![...Object.values(draft), ...Object.values(filters)].some(Boolean)}
              onClick={() => { setDraft(emptyFilters); applyFilters(emptyFilters); searchRef.current?.focus(); }}>
              Xóa bộ lọc
            </Button>
          </div>
        </form>

        <section aria-label="Danh sách chuyến" className="min-w-0 rounded-[8px] border border-[#D8E2EF] bg-white"
          aria-busy={trips.state.phase === "loading"}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D8E2EF] bg-[#E8EEF8] px-4 py-3 text-[#1A4280]">
            <h2 className="text-sm font-bold">Danh sách chuyến</h2>
            {data && <p role="status" className="text-xs tabular-nums">{data.pagination.totalItems} chuyến</p>}
          </div>
          {trips.state.phase === "loading" && <SkeletonRows rows={4} />}
          {trips.state.phase === "error" && <div className="p-4"><Notice tone="danger" title="Không tải được danh sách chuyến"
            action={<Button type="button" variant="outline" onClick={trips.reload}>Thử lại</Button>} /></div>}
          {data && !data.items.length && <p className="px-4 py-8 text-center text-sm text-[#3D4E66]">
            Không tìm thấy chuyến. Hãy thử đổi trạng thái, năm hoặc từ khóa.
          </p>}
          {data && data.items.length > 0 && <>
            <div role="region" aria-label="Bảng chuyến để xem chi phí" tabIndex={0} className={cn("overflow-x-auto", focusClass)}>
              <table className="w-full text-sm">
                <thead className={tableHeading}><tr>
                  <th scope="col" className="hidden px-3 py-2.5 sm:table-cell">Mã chuyến</th>
                  <th scope="col" className="px-3 py-2.5">Tuyến</th>
                  <th scope="col" className="px-3 py-2.5">Khởi hành</th>
                  <th scope="col" className="hidden px-3 py-2.5 sm:table-cell">Trạng thái</th>
                  <th scope="col" className="w-8"><span className="sr-only">Thao tác</span></th>
                </tr></thead>
                <tbody className="divide-y divide-[#E8EEF8]">
                  {data.items.map(item => {
                    const selected = departure?.departure_id === item.departure_id;
                    return <tr key={item.departure_id} onClick={writing ? undefined : openRecordFromRow}
                      className={cn(recordRowClass, selected ? "bg-[#E8EEF8]" : "even:bg-[#F7FAFE] hover:bg-[#EEF4FC]")}>
                      <td className="hidden px-3 py-3 align-top text-xs tabular-nums text-[#3D4E66] sm:table-cell">#{item.departure_id}</td>
                      <th scope="row" className="px-3 py-3 text-left align-top">
                        <button type="button" data-record aria-current={selected ? "true" : undefined}
                          aria-label={`Xem chi phí chuyến #${item.departure_id} · ${item.trip_name}`}
                          className={cn("cursor-pointer text-left font-semibold wrap-anywhere text-[#1A4280] hover:underline", focusClass)}
                          onClick={event => showDeparture(item, event.currentTarget)} disabled={writing}>
                          {item.trip_name}
                        </button>
                        <span className="mt-0.5 block text-xs font-normal text-[#3D4E66] sm:hidden">#{item.departure_id}</span>
                        <div className="mt-1 sm:hidden"><DepartureStatusPill status={item.status} /></div>
                      </th>
                      <td className="px-3 py-3 align-top"><VietnamTimeCell iso={item.departure_date} /></td>
                      <td className="hidden px-3 py-3 align-top sm:table-cell"><DepartureStatusPill status={item.status} /></td>
                      <td className="px-2 text-[#2458A6]"><ChevronRight aria-hidden="true" className="size-4" /></td>
                    </tr>;
                  })}
                </tbody>
              </table>
            </div>
            <Pagination label="Phân trang danh sách chuyến" noun="chuyến" {...data.pagination} disabled={writing}
              onChange={next => { setPage(next); setDeparture(null); }} />
          </>}
        </section>
      </MasterDetailSplit>
    </div>
  );
}

function TripExpenses({ departure, onUnauthorized, onWritingChange }: {
  departure: DepartureOptionDto; onUnauthorized: () => void; onWritingChange: (busy: boolean) => void;
}) {
  const departureId = departure.departure_id;
  const [page, setPage] = useState(1);
  const [type, setType] = useState<(typeof manualExpenseTypes)[number]>("Fuel");
  const [expenseOpen, setExpenseOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [saved, setSaved] = useState(false);
  const attempt = useRef<{ form: string; key: string } | null>(null);

  const load = useLoad<DepartureExpensesDto>(`${departureId}:${page}`, async signal => {
    try {
      return await request<DepartureExpensesDto>(`${endpoint}?departure_id=${departureId}&page=${page}`, signal);
    } catch (error) {
      if (!signal.aborted && error instanceof AccountClientError && error.status === 401) onUnauthorized();
      throw error;
    }
  });
  const data = load.state.phase === "ready" ? load.state.data : null;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !data?.can_record_expense) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const body = { departure_id: departureId, cost_type: type, staff_id: null,
      amount: expenseAmount(fields.get("amount")), description: String(fields.get("description") ?? "").trim() };
    const fingerprint = JSON.stringify(body);
    const key = attempt.current?.form === fingerprint ? attempt.current.key : generateSupplyIdempotencyKey();
    const parsed = createExpenseSchema.safeParse({ ...body, idempotency_key: key });
    setSaved(false);
    if (!parsed.success) { setFailure("Kiểm tra số tiền và nội dung khoản chi."); return; }
    attempt.current = { form: fingerprint, key };
    setFailure("");
    setBusy(true);
    onWritingChange(true);
    try {
      await request<DepartureExpenseDto>(endpoint, undefined, parsed.data, "POST");
      attempt.current = null;
      form.reset();
      setSaved(true);
      setExpenseOpen(false);
      setPage(1);
      load.reload();
    } catch (error) {
      if (error instanceof AccountClientError && error.status === 401) onUnauthorized();
      else setFailure(error instanceof Error ? error.message : "Chưa lưu được chi phí.");
    } finally { setBusy(false); onWritingChange(false); }
  }

  const expenseForm = expenseOpen && (
    <form id="expense-entry-form" method="post" onSubmit={save} className="space-y-3 rounded-[8px] border border-[#D8E2EF] bg-[#F3F6FB] p-4" aria-label="Ghi chi phí phát sinh">
      <h3 className="text-sm font-bold text-[#263449]">Ghi chi phí phát sinh</h3>
      <SelectField id="expense-type" label="Loại chi phí" value={type}
        onChange={value => { setType(value as typeof type); }} disabled={busy}
        options={manualExpenseTypes.map(value => ({ value, label: labels[value] }))} />
      <label className="grid gap-1.5 text-sm font-semibold text-[#263449]">Số tiền (đồng)
        <Input name="amount" inputMode="numeric" maxLength={18} required disabled={busy}
          placeholder="Ví dụ 1.500.000" className={filterControlClass} />
      </label>
      <label className="grid gap-1.5 text-sm font-semibold text-[#263449]">Nội dung khoản chi
        <Input name="description" maxLength={300} required disabled={busy}
          placeholder="Ví dụ Nhiên liệu lượt đi và về" className={filterControlClass} />
      </label>
      {failure && <p role="alert" className="text-sm text-[#C62828]">{failure}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={() => setExpenseOpen(false)}>Hủy</Button>
        <Button type="submit" variant="brand" disabled={!data} isLoading={busy}>Lưu khoản chi</Button>
      </div>
    </form>
  );

  return (
      <div className="@container min-w-0 space-y-4">
        {saved && <p role="status" className="text-sm font-semibold text-[#186734]">Đã lưu khoản chi.</p>}
        {load.state.phase === "loading" && <SkeletonRows rows={3} />}
        {load.state.phase === "error" && <Notice tone="danger" title="Không tải được chi phí"
          action={<button type="button" className={buttonOutline} onClick={load.reload}>Thử lại</button>} />}
        {data && <>
          <section aria-label="Tóm tắt chi phí chuyến" className="overflow-hidden rounded-[8px] border border-[#D8E2EF]">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-[#E8EEF8] px-3 py-2.5 text-[#1A4280]">
              <h3 className="text-sm font-bold">Tổng khoản chi đã ghi</h3>
              <strong className="text-base tabular-nums">{formatMoney(data.total)}</strong>
            </div>
            <dl className="divide-y divide-[#E8EEF8] px-3 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 py-2.5 font-semibold text-[#263449]">
                <dt>Chi phí chuyến trên Thống kê</dt>
                <dd className="whitespace-nowrap tabular-nums">{formatMoney(parseVnd(data.breakdown.vehicle) + parseVnd(data.breakdown.other))}</dd>
              </div>
              {([["Nhiên liệu và cầu đường", data.breakdown.vehicle], ["Chi phí khác", data.breakdown.other]] as const).map(([label, amount]) => (
                <div key={label} className="flex flex-wrap justify-between gap-x-2 py-2 pl-3 text-xs text-[#3D4E66]">
                  <dt>{label}</dt><dd className="tabular-nums">{formatMoney(amount)}</dd>
                </div>
              ))}
              <div className="flex flex-wrap justify-between gap-x-2 py-2.5 text-[#263449]">
                <dt>Thù lao nhân sự</dt><dd className="font-semibold tabular-nums">{formatMoney(data.breakdown.staff)}</dd>
              </div>
              <div className="flex flex-wrap justify-between gap-x-2 py-2.5 text-[#263449]">
                <dt>Vật tư đã dùng</dt>
                <dd className="font-semibold tabular-nums">{data.breakdown.supplies === null ? "Thiếu giá nhập" : formatMoney(data.breakdown.supplies)}</dd>
              </div>
              <div className="flex flex-wrap justify-between gap-x-2 py-2.5 font-semibold text-[#1A4280]">
                <dt>Tổng chi phí phân bổ cho chuyến</dt>
                <dd className="tabular-nums">{data.breakdown.allocated_total === null ? "Thiếu giá nhập" : formatMoney(data.breakdown.allocated_total)}</dd>
              </div>
            </dl>
          </section>
          {data.can_record_expense ? <div>
            <Button type="button" variant="brand" disabled={busy} aria-expanded={expenseOpen}
              aria-controls={expenseOpen ? "expense-entry-form" : undefined} onClick={() => {
                setFailure(""); setSaved(false); setExpenseOpen(open => !open);
              }}>
              <Plus aria-hidden="true" className="size-4" /> Ghi khoản phát sinh
            </Button>
          </div> : <p className="text-sm text-[#3D4E66]">Có thể bổ sung khoản phát sinh sau khi chuyến kết thúc.</p>}
          {data.can_record_expense && expenseForm}
          <h3 className="text-sm font-bold text-[#263449]">Các khoản đã ghi</h3>
          {data.items.length ? <div role="region" aria-label="Danh sách khoản chi" tabIndex={0}
            className="overflow-x-auto rounded-[8px] border border-[#D8E2EF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2458A6]">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#163669] bg-[#1A4280] text-xs font-semibold text-white"><tr>
                <th scope="col" className="px-3 py-2.5">Loại chi</th>
                <th scope="col" className="hidden px-3 py-2.5 @lg:table-cell">Nội dung</th>
                <th scope="col" className="hidden px-3 py-2.5 @lg:table-cell">Ghi nhận lúc</th>
                <th scope="col" className="px-3 py-2.5 text-right">Số tiền</th>
              </tr></thead>
              <tbody className="divide-y divide-[#E8EEF8]">
                {data.items.map(item => <tr key={item.cost_id} className="bg-white even:bg-[#F7FAFE]">
                  <th scope="row" className="px-3 py-2.5 font-semibold text-[#263449]">
                    {labels[item.cost_type]}
                    {item.staff && (
                      <span className="block text-xs font-normal text-[#3D4E66]">
                        {item.staff.full_name} · #{item.staff.staff_id}
                      </span>
                    )}
                    <span className="mt-1 block wrap-anywhere text-xs font-normal text-[#3D4E66] @lg:hidden">{item.description}</span>
                    <span className="mt-1 block text-xs font-normal tabular-nums text-[#3D4E66] @lg:hidden">{formatVietnamTimestamp(item.created_at)}</span>
                  </th>
                  <td className="hidden wrap-anywhere px-3 py-2.5 text-[#263449] @lg:table-cell">{item.description}</td>
                  <td className="hidden px-3 py-2.5 @lg:table-cell"><VietnamTimeCell iso={item.created_at} /></td>
                  <td className="px-3 py-2.5 text-right font-medium tabular-nums whitespace-nowrap text-[#263449]">{formatMoney(item.amount)}</td>
                </tr>)}
              </tbody>
            </table>
          </div> : <p className="text-sm text-[#3D4E66]">Chưa có khoản chi cho chuyến này.</p>}
          {data.pagination.totalPages > 1 && <Pagination label="Phân trang chi phí chuyến" noun="khoản chi" {...data.pagination} onChange={setPage}
            disabled={expenseOpen} />}
          <details className="rounded-[8px] border border-[#D8E2EF] text-sm text-[#263449]">
            <summary className={cn("cursor-pointer px-3 py-2.5 font-semibold", focusClass)}>Vật tư đã dùng và nguồn chi phí</summary>
            <div className="space-y-3 border-t border-[#D8E2EF] p-3">
              {data.supplies.length ? <>
                <dl className="divide-y divide-[#E8EEF8] text-xs">
                  {data.supplies.map(row => <div key={row.item_id} className="flex flex-wrap justify-between gap-2 py-2">
                    <dt><strong>{row.name}</strong>
                      <span className="mt-0.5 block text-[#3D4E66]">Cấp {row.issued} · Hoàn {row.returned} · Đã dùng {row.used} {row.unit}</span>
                    </dt>
                    <dd className="font-semibold tabular-nums">{row.amount === null ? "Thiếu giá nhập" : formatMoney(row.amount)}</dd>
                  </div>)}
                </dl>
                <p className="text-xs text-[#3D4E66]">Chi mua vật tư trong Thống kê được tổng hợp từ phiếu nhập kho.</p>
              </> : <p className="text-xs text-[#3D4E66]">Chuyến chưa ghi nhận vật tư xuất dùng.</p>}
              <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs font-semibold text-[#2458A6] [&_a]:underline [&_a]:underline-offset-4">
                <Link href="/staff">Phân công nhân sự</Link>
                <Link href="/staff?tab=fleet">Đội xe và bảo dưỡng</Link>
                <Link href="/staff/supplies/receipts">Phiếu nhập kho</Link>
              </div>
            </div>
          </details>
        </>}
      </div>
  );
}
