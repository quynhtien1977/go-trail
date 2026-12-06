"use client";

import { Pagination } from "@/components/ui/pagination";

import { openRecordFromRow, recordRowClass } from "@/components/ui/record-activation";

import Link from "next/link";
import { useState } from "react";
import { useSession } from "next-auth/react";
import { ChevronRight, Lock, LockOpen, ReceiptText, RefreshCw, Trash2, UserRound, Users } from "lucide-react";
import type { CustomerSummaryDto } from "@/schemas/customer";
import { cn } from "@/lib/utils";
import {
  PAGE_SIZES,
  INVOICE_STATUS_LABELS, INVOICE_STATUS_TONE, customerClient, describeFailure, describeResponsible,
  describeTicket, directoryCapabilities, formatCount, formatDate, formatDateTime, formatVnd, updateAccountAccess,
  type AccountStatus, type CustomerQuery, type Failure,
} from "@/lib/customer-account-ui";
import {
  Avatar, Dialog, Drawer, EmptyBlock, Notice, SkeletonRows, Spinner, StatTile, StatusTag, Tag,
  buttonDanger, buttonGreen, buttonOutline, buttonOutlineDanger, buttonOutlineGreen,
} from "./ui-parts";
import { useLoad } from "./use-load";
import { useAccountSubmit } from "./use-account-submit";
import { RemoveAccountDialog } from "./remove-account-dialog";
import { FilterBar, FilterSelect } from "@/components/ui/filter-actions";
import { filterControlClass as input, filterFieldClass } from "@/components/ui/filter-toolbar";


export function CustomerDirectory() {
  const { data: session, status: sessionStatus } = useSession();
  const caps = directoryCapabilities(session?.user?.role);
  const [query, setQuery] = useState<CustomerQuery>({ page: 1, pageSize: 20 });
  const [search, setSearch] = useState("");
  const [draftStatus, setDraftStatus] = useState<CustomerQuery["status"]>(query.status);
  const [selected, setSelected] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ tone: "info" | "danger"; title: string; detail?: string } | null>(null);
  const enabled = sessionStatus === "authenticated" && caps.canReadCustomers;

  const list = useLoad(enabled ? JSON.stringify([session?.user?.user_id, session?.user?.auth_version, query]) : null, (signal) => customerClient.list(query, signal));
  // Load counts after the list, one request at a time, to avoid a burst of duplicate directory queries.
  const statsEnabled = enabled && list.state.phase === "ready";
  const stats = useLoad(statsEnabled ? JSON.stringify([session?.user?.user_id, session?.user?.auth_version, "stats"]) : null, async (signal) => {
    const all = await customerClient.list({ page: 1, pageSize: 10 }, signal);
    const active = await customerClient.list({ page: 1, pageSize: 10, status: "Active" }, signal);
    const locked = await customerClient.list({ page: 1, pageSize: 10, status: "Locked" }, signal);
    return { all: all.pagination.totalItems, active: active.pagination.totalItems, locked: locked.pagination.totalItems };
  });

  if (sessionStatus === "loading") return <SkeletonRows />;
  if (!caps.canReadCustomers) {
    return <Notice tone="danger" title="Bạn không có quyền xem danh sách khách hàng">Trang này dành cho quản trị viên và quản lý tuyến.</Notice>;
  }

  function onSearch() {
    setQuery((current) => ({ ...current, page: 1, q: search.trim() || undefined, status: draftStatus }));
  }
  function resetFilters() {
    setSearch("");
    setDraftStatus(undefined);
    setQuery(current => ({ page: 1, pageSize: current.pageSize }));
  }
  function refreshAll() { list.reload(); stats.reload(); }

  const data = list.state.data;
  const failure = list.state.phase === "error" ? describeFailure(list.state.code, list.state.status) : null;
  const statsFailure = statsEnabled && stats.state.phase === "error" ? describeFailure(stats.state.code, stats.state.status) : null;
  const statsLoading = list.state.phase === "loading" || (statsEnabled && stats.state.phase === "loading");

  function afterRemove() {
    setSelected(null);
    if (data?.items.length === 1 && query.page > 1) setQuery(current => ({ ...current, page: current.page - 1 }));
    setNotice({ tone: "info", title: "Đã xóa tài khoản khách hàng" });
    refreshAll();
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[#263449]">Quản lý khách hàng</h1>
          <p className="mt-1 text-sm text-[#3D4E66]">
            {caps.customerScope === "all" ? "Tra cứu khách hàng và lịch sử đặt vé." : "Khách hàng thuộc các hóa đơn bạn phụ trách."}
          </p>
        </div>
        <button type="button" onClick={refreshAll} disabled={list.state.phase === "loading"} className={buttonOutline}>
          <RefreshCw aria-hidden="true" className={cn("size-4", list.state.phase === "loading" && "animate-spin")} /> Làm mới
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatTile label="Tổng khách hàng" value={stats.state.data?.all ?? null} loading={statsLoading} />
        <StatTile label="Đang hoạt động" value={stats.state.data?.active ?? null} tone="success" loading={statsLoading} />
        <StatTile label="Đã khóa" value={stats.state.data?.locked ?? null} tone="danger" loading={statsLoading} />
      </div>
      {statsFailure && <FailureNotice failure={statsFailure} onRetry={stats.reload} />}

      {notice && <Notice tone={notice.tone} title={notice.title}>{notice.detail}</Notice>}

      <FilterBar label="Lọc khách hàng" onApply={onSearch} onReset={resetFilters}>
        <label className={filterFieldClass}>
          Tìm khách hàng
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} maxLength={100}
            placeholder="Tên, email hoặc số điện thoại" className={input} />
        </label>
        <FilterSelect label="Trạng thái" value={draftStatus ?? ""}
          onChange={event => setDraftStatus((event.target.value || undefined) as CustomerQuery["status"])}
          options={[{ value: "", label: "Tất cả trạng thái" }, { value: "Active", label: "Đang hoạt động" },
            { value: "Locked", label: "Đã khóa" }]} />
      </FilterBar>

      <section aria-label="Danh sách khách hàng" className="overflow-hidden rounded-[8px] border border-[#D8E2EF] bg-white">
        {failure && !data ? (
          <div className="p-4"><FailureNotice failure={failure} onRetry={list.reload} /></div>
        ) : !data ? (
          <SkeletonRows />
        ) : data.items.length === 0 ? (
          <EmptyBlock icon={<Users aria-hidden="true" className="size-10" />} title="Không có khách hàng phù hợp"
            action={(query.q || query.status) ? <button type="button" className={buttonOutline}
              onClick={resetFilters}>Xem toàn bộ</button> : undefined}>
            {(query.q || query.status) ? "Thử đổi từ khóa hoặc bộ lọc trạng thái." : "Chưa có khách hàng nào trong phạm vi của bạn."}
          </EmptyBlock>
        ) : (
          <>
            {failure && <div className="p-4 pb-0"><FailureNotice failure={failure} onRetry={list.reload} /></div>}
            <CustomerTable items={data.items} onOpen={setSelected} />
            <CustomerCards items={data.items} onOpen={setSelected} />
            <Pagination page={data.pagination.page} totalPages={data.pagination.totalPages} totalItems={data.pagination.totalItems}
              pageSize={data.pagination.pageSize} pageSizes={PAGE_SIZES} label="Phân trang khách hàng" noun="khách hàng"
              onChange={(page) => setQuery((current) => ({ ...current, page }))}
              onPageSize={(pageSize) => setQuery((current) => ({ ...current, page: 1, pageSize }))} />
          </>
        )}
      </section>

      {selected !== null && (
        <CustomerDetailDrawer key={`${session?.user?.user_id}-${session?.user?.auth_version}-${selected}`} customerId={selected} canManage={caps.canManageAccounts} onClose={() => setSelected(null)}
          onChanged={(message) => { setNotice({ tone: "info", title: message }); refreshAll(); }} onRemoved={afterRemove} />
      )}
    </div>
  );
}

function FailureNotice({ failure, onRetry }: { failure: Failure; onRetry: () => void }) {
  return (
    <Notice tone="danger" title={failure.title}
      action={failure.signIn ? <Link href="/staff/login" className={buttonOutline}>Đăng nhập lại</Link>
        : failure.retryable ? <button type="button" onClick={onRetry} className={buttonOutline}>Thử lại</button> : undefined}>
      {failure.detail}
    </Notice>
  );
}

function CustomerTable({ items, onOpen }: { items: CustomerSummaryDto[]; onOpen: (id: number) => void }) {
  return (
    <div className="hidden overflow-x-auto xl:block">
      <table className="w-full min-w-[760px] text-left text-sm">
        <thead className="border-b border-[#163669] bg-[#1A4280] text-xs font-semibold text-white">
          <tr>
            <th scope="col" className="px-4 py-3">Khách hàng</th>
            <th scope="col" className="px-4 py-3">Số điện thoại</th>
            <th scope="col" className="px-4 py-3 text-center">Trạng thái</th>
            <th scope="col" className="px-4 py-3 text-right">Số đơn</th>
            <th scope="col" className="px-4 py-3">Đặt gần nhất</th>
            <th scope="col" className="px-4 py-3">Ngày tạo</th>
              <th scope="col" className="px-4 py-3 text-right">Thao tác</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#E8EEF8]">
          {items.map((customer) => (
            <tr key={customer.user_id} className={cn("bg-white even:bg-[#F7FAFE] hover:bg-[#EEF4FC]", recordRowClass)} onClick={openRecordFromRow}>
              <td className="px-4 py-3">
                <div className="flex items-center gap-3">
                  <Avatar name={customer.full_name} />
                  <div className="min-w-0">
                    <p className="truncate font-bold text-[#263449]">{customer.full_name}</p>
                    <p className="truncate text-xs text-[#3D4E66]">{customer.email}</p>
                  </div>
                </div>
              </td>
              <td className="whitespace-nowrap px-4 py-3 text-[#263449]">{customer.phone}</td>
              <td className="px-4 py-3 text-center"><StatusTag status={customer.status} /></td>
              <td className="px-4 py-3 text-right tabular-nums text-[#263449]">{formatCount(customer.invoice_count)}</td>
              <td className={cn("whitespace-nowrap px-4 py-3", customer.last_booking_at ? "text-[#263449]" : "text-[#3D4E66]")}>{formatDate(customer.last_booking_at)}</td>
              <td className="whitespace-nowrap px-4 py-3 text-[#3D4E66]">{formatDate(customer.created_at)}</td>
              <td className="px-4 py-3 text-right">
                <button type="button" data-record onClick={() => onOpen(customer.user_id)}
                  className="inline-flex min-h-9 items-center gap-1 whitespace-nowrap font-semibold text-[#2458A6] hover:text-[#1A4280] hover:underline">
                  Xem chi tiết <ChevronRight aria-hidden="true" className="size-4" />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CustomerCards({ items, onOpen }: { items: CustomerSummaryDto[]; onOpen: (id: number) => void }) {
  return (
    <ul className="divide-y divide-[#E8EEF8] xl:hidden">
      {items.map((customer) => (
        <li key={customer.user_id}>
          <button type="button" onClick={() => onOpen(customer.user_id)} className="flex w-full items-center gap-3 p-4 text-left hover:bg-[#EEF4FC]">
            <Avatar name={customer.full_name} />
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="truncate font-bold text-[#263449]">{customer.full_name}</span>
                <StatusTag status={customer.status} />
              </div>
              <p className="truncate text-xs text-[#3D4E66]">{customer.phone} · {customer.email}</p>
              <p className="text-xs text-[#3D4E66]">{formatCount(customer.invoice_count)} đơn · Đặt gần nhất {formatDate(customer.last_booking_at)}</p>
            </div>
            <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-[#3D4E66]" />
          </button>
        </li>
      ))}
    </ul>
  );
}

function CustomerDetailDrawer({ customerId, canManage, onClose, onChanged, onRemoved }: {
  customerId: number; canManage: boolean; onClose: () => void; onChanged: (message: string) => void; onRemoved: () => void;
}) {
  const detail = useLoad(`customer-${customerId}`, (signal) => customerClient.detail(customerId, signal));
  const [confirm, setConfirm] = useState<AccountStatus | "delete" | null>(null);
  const data = detail.state.data;
  const customer = data?.customer;

  return (
    <>
      <Drawer labelledBy="customer-detail-title" onClose={onClose}
        title={customer ? (
          <div className="flex items-center gap-3">
            <Avatar name={customer.full_name} size="lg" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="customer-detail-title" className="truncate text-base font-bold">{customer.full_name}</h2>
                <StatusTag status={customer.status} />
              </div>
              <p className="text-xs text-[#5C636A]">Chi tiết hồ sơ khách hàng</p>
            </div>
          </div>
        ) : <h2 id="customer-detail-title" className="text-base font-bold">Chi tiết khách hàng</h2>}
        footer={<div className="flex items-center justify-between gap-3">
          <span className="text-xs text-[#5C636A]">Hiển thị tối đa 50 đơn gần nhất.</span>
          <button type="button" onClick={onClose} className={buttonOutline}>Đóng</button>
        </div>}>
        {detail.state.phase === "error" && !data ? (
          <FailureNotice failure={describeFailure(detail.state.code, detail.state.status)} onRetry={detail.reload} />
        ) : !customer || !data ? (
          <SkeletonRows rows={4} />
        ) : (
          <div className="space-y-5">
            <dl className="divide-y divide-[#E8EEF8] rounded-[8px] border border-[#D8E2EF] bg-[#F3F6FB]/75 px-3 text-sm">
              {[
                ["Email", customer.email],
                ["Số điện thoại", customer.phone],
                ["Ngày tạo tài khoản", formatDate(customer.created_at)],
                ["Số đơn đã đặt", formatCount(customer.invoice_count)],
                ["Lần đặt gần nhất", formatDate(customer.last_booking_at)],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-3 py-2.5">
                  <dt className="text-[#3D4E66]">{label}</dt>
                  <dd className="min-w-0 break-all text-right font-medium text-[#263449]">{value}</dd>
                </div>
              ))}
            </dl>

            {canManage && (
              <div className="flex flex-wrap gap-2">
                {customer.status === "Active" ? (
                  <button type="button" onClick={() => setConfirm("Locked")} className={buttonOutlineDanger}>
                    <Lock aria-hidden="true" className="size-4" /> Khóa tài khoản
                  </button>
                ) : (
                  <button type="button" onClick={() => setConfirm("Active")} className={buttonOutlineGreen}>
                    <LockOpen aria-hidden="true" className="size-4" /> Mở khóa tài khoản
                  </button>
                )}
                <button type="button" onClick={() => setConfirm("delete")} className={buttonOutlineDanger}>
                  <Trash2 aria-hidden="true" className="size-4" /> Xóa
                </button>
              </div>
            )}

            <section aria-labelledby="booking-history-title" className="space-y-3">
              <h3 id="booking-history-title" className="font-bold">Lịch sử đặt vé</h3>
              {data.bookings.length === 0 ? (
                <EmptyBlock icon={<ReceiptText aria-hidden="true" className="size-8" />} title="Chưa có đơn đặt vé">
                  Khách hàng này chưa đặt chuyến nào.
                </EmptyBlock>
              ) : data.bookings.map((booking) => {
                const responsible = describeResponsible(booking);
                return (
                  <article key={booking.invoice_id} className="space-y-1.5 rounded-[8px] border border-[#D8E2EF] bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-[#263449]">Hóa đơn #{booking.invoice_id}</span>
                      <div className="flex items-center gap-2">
                        <span className="font-bold tabular-nums text-[#263449]">{formatVnd(booking.total_amount)}</span>
                        <Tag tone={INVOICE_STATUS_TONE[booking.status]}>{INVOICE_STATUS_LABELS[booking.status]}</Tag>
                      </div>
                    </div>
                    <p className="font-bold text-[#263449]">{booking.trip_name}</p>
                    <p className="text-xs text-[#3D4E66]">Khởi hành {formatDateTime(booking.departure_date)} · Đặt ngày {formatDate(booking.created_at)}</p>
                    {responsible && <p className="text-xs text-[#3D4E66]">Phụ trách: {responsible}</p>}
                    {booking.tickets.length > 0 && (
                      <ul className="space-y-1 border-t border-[#E8EEF8] pt-2">
                        {booking.tickets.map((ticket) => (
                          <li key={ticket.detail_id} className="rounded-[5px] bg-[#F3F6FB] px-2 py-1 text-xs text-[#263449]">{describeTicket(ticket, booking.status)}</li>
                        ))}
                      </ul>
                    )}
                  </article>
                );
              })}
            </section>
          </div>
        )}
      </Drawer>

      {canManage && confirm === "delete" && customer && (
        <RemoveAccountDialog account={customer} onClose={() => setConfirm(null)} onDone={onRemoved} />
      )}
      {canManage && confirm && confirm !== "delete" && customer && (
        <LockDialog name={customer.full_name} email={customer.email} target={confirm} userId={customer.user_id}
          onClose={() => setConfirm(null)}
          onDone={() => { setConfirm(null); detail.reload(); onChanged(confirm === "Locked" ? "Đã khóa tài khoản khách hàng" : "Đã mở khóa tài khoản khách hàng"); }} />
      )}
    </>
  );
}

// Real A01 call: customers here come from the C03 API, so their ids are real accounts.
function LockDialog({ name, email, target, userId, onClose, onDone }: {
  name: string; email: string; target: AccountStatus; userId: number; onClose: () => void; onDone: () => void;
}) {
  const locking = target === "Locked";
  const { busy, failure, run } = useAccountSubmit(locking ? "lock" : "unlock");

  return (
    <Dialog labelledBy="customer-lock-title" busy={busy} onClose={onClose}
      title={<>{locking ? <Lock aria-hidden="true" className="size-5 text-[#C62828]" /> : <LockOpen aria-hidden="true" className="size-5 text-[#186734]" />}
        {locking ? "Khóa tài khoản" : "Mở khóa tài khoản"}</>}
      actions={<>
        <button type="button" onClick={onClose} disabled={busy} className={buttonOutline}>Hủy</button>
        <button type="button" onClick={() => run(async () => {
          await updateAccountAccess(userId, { status: target });
          onDone();
        })} disabled={busy} className={locking ? buttonDanger : buttonGreen}>
          {busy ? <Spinner /> : locking ? <Lock aria-hidden="true" className="size-4" /> : <LockOpen aria-hidden="true" className="size-4" />}
          {locking ? "Khóa tài khoản" : "Mở khóa"}
        </button>
      </>}>
      <div className="flex items-center gap-3">
        <span className="flex size-10 items-center justify-center rounded-[5px] bg-[#F5F5F5]"><UserRound aria-hidden="true" className="size-5" /></span>
        <div className="min-w-0">
          <p className="truncate font-bold">{name}</p>
          <p className="truncate text-sm text-[#5C636A]">{email}</p>
        </div>
      </div>
      {locking ? (
        <Notice tone="warning" title="Người dùng sẽ bị đăng xuất">
          Tài khoản không thể đăng nhập cho đến khi được mở khóa. Đơn đặt vé và vé đã mua được giữ nguyên.
        </Notice>
      ) : (
        <p className="text-sm">Sau khi mở khóa, người dùng đăng nhập lại bình thường. Mật khẩu không thay đổi.</p>
      )}
      {failure && <Notice tone="danger" title={failure.title}>{failure.detail}</Notice>}
    </Dialog>
  );
}
