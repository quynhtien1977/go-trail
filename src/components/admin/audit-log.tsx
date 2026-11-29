"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useSession } from "next-auth/react";
import { ArrowRight, History, RefreshCw, Search } from "lucide-react";
import {
  Avatar, Drawer, EmptyBlock, Notice, Pagination, SkeletonRows, Tag, buttonOutline, smallButton,
} from "@/components/accounts/ui-parts";
import { useLoad } from "@/components/accounts/use-load";
import { cn } from "@/lib/utils";
import { describeFailure, formatCount, formatDate, roleLabel } from "@/lib/customer-account-ui";
import {
  AUDIT_ACTIONS, AUDIT_RANGES, AUDIT_TABLE_FILTERS, AUDIT_TABLE_LABELS, auditActionLabel, auditClient, auditObjectLabel,
  describeAuditChange, isAutomatic, isUnauthorizedLoad, parseAuditUserId, validRecordId, watchUnauthorized,
  type AuditAction, type AuditItem, type AuditQuery, type AuditRange, type AuditTable,
} from "@/lib/admin-insights-ui";

const fieldClass = "h-11 w-full rounded-[5px] border border-[#E0E0E0] bg-white px-3 text-sm outline-none focus:border-[#186734] focus:ring-2 focus:ring-[#186734]/15";

const timeFormat = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
function auditTime(iso: string, seconds = false) {
  const time = timeFormat.format(new Date(iso));
  return `${formatDate(iso)} ${seconds ? time : time.slice(0, 5)}`;
}

// Where "Mở …" in the detail drawer leads for each object type (only pages that exist today).
const OBJECT_LINKS: Record<string, { href: string; label: string }> = {
  users: { href: "/admin/accounts", label: "Mở tài khoản" },
  payments: { href: "/admin/reconciliation", label: "Mở đối soát" },
  supply_items: { href: "/staff/supplies", label: "Mở kho vật tư" },
  supply_transactions: { href: "/staff/supplies", label: "Mở kho vật tư" },
  system_settings: { href: "/admin/settings", label: "Mở cấu hình" },
};

// Q04 audit log (Stitch "Q04 - Audit Log" + "Q04 - Audit Detail") on GET /api/admin/audit. Read-only.
export function AuditLog() {
  const { data: session, status: sessionStatus } = useSession();
  const [revokedKey, setRevokedKey] = useState<string | null>(null);
  const actorKey = sessionStatus === "authenticated" && session?.user
    ? `${session.user.user_id}:${session.user.auth_version}`
    : null;

  if (revokedKey !== null && (sessionStatus === "unauthenticated" || (actorKey !== null && revokedKey !== actorKey))) {
    setRevokedKey(null);
  }

  const handleUnauthorized = useCallback((failedActorKey: string) => {
    setRevokedKey((current) => (actorKey && failedActorKey === actorKey ? actorKey : current));
  }, [actorKey]);

  if (sessionStatus === "loading") return <SkeletonRows />;
  if (sessionStatus !== "authenticated" || !session?.user || !actorKey || revokedKey === actorKey) {
    return (
      <Notice tone="danger" title="Phiên đăng nhập đã kết thúc"
        action={<Link href="/staff/login?callbackUrl=/admin/audit" className={buttonOutline}>Đăng nhập lại</Link>}>
        Vui lòng đăng nhập lại để xem nhật ký hoạt động.
      </Notice>
    );
  }
  if (session.user.role !== "Admin") {
    return (
      <Notice tone="danger" title="Bạn không có quyền xem nhật ký hoạt động">
        Trang này chỉ dành cho quản trị viên.
      </Notice>
    );
  }

  return <AuditLogView key={actorKey} actorKey={actorKey} onUnauthorized={handleUnauthorized} />;
}

function AuditLogView({ actorKey, onUnauthorized }: { actorKey: string; onUnauthorized: (actorKey: string) => void }) {
  const [now, setNow] = useState(() => new Date());
  const [draftRecord, setDraftRecord] = useState("");
  const [recordError, setRecordError] = useState<string | null>(null);
  const [draftUserId, setDraftUserId] = useState("");
  const [userIdError, setUserIdError] = useState<string | null>(null);
  const [actorSearch, setActorSearch] = useState("");
  const [debouncedActorSearch, setDebouncedActorSearch] = useState("");
  const [query, setQuery] = useState<AuditQuery>({ page: 1, pageSize: 20, range: "7d" });
  const [selected, setSelected] = useState<AuditItem | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedActorSearch(actorSearch.trim()), 250);
    return () => clearTimeout(timer);
  }, [actorSearch]);

  const reportUnauthorized = useCallback(() => onUnauthorized(actorKey), [onUnauthorized, actorKey]);
  const list = useLoad(JSON.stringify(["audit", actorKey, query, now.getTime()]),
    (signal) => watchUnauthorized(auditClient.list(query, now, signal), signal, reportUnauthorized));
  const actors = useLoad(JSON.stringify(["audit-actors", actorKey, debouncedActorSearch]),
    (signal) => watchUnauthorized(auditClient.actors({ q: debouncedActorSearch || undefined, maxPages: 10 }, signal), signal, reportUnauthorized));
  const summary = useLoad(JSON.stringify(["audit-summary", actorKey, now.getTime()]), async (signal) => {
    const week = { range: "7d" as const };
    const [total, roles, statuses, money, prices] = await Promise.all([
      watchUnauthorized(auditClient.count(week, now, signal), signal, reportUnauthorized),
      watchUnauthorized(auditClient.count({ ...week, action: "RoleChanged" }, now, signal), signal, reportUnauthorized),
      watchUnauthorized(auditClient.count({ ...week, action: "AccountStatusChanged" }, now, signal), signal, reportUnauthorized),
      watchUnauthorized(auditClient.count({ ...week, action: "MoneyRecorded" }, now, signal), signal, reportUnauthorized),
      watchUnauthorized(auditClient.count({ ...week, action: "TripPriceChanged" }, now, signal), signal, reportUnauthorized),
    ]);
    return { total, accounts: roles + statuses, moneyAndPrice: money + prices };
  });

  const unauthorized = isUnauthorizedLoad(list.state) || isUnauthorizedLoad(actors.state) || isUnauthorizedLoad(summary.state);

  useEffect(() => {
    if (unauthorized) reportUnauthorized();
  }, [unauthorized, reportUnauthorized]);

  if (unauthorized) return null;

  const set = (patch: Partial<AuditQuery>) => setQuery((current) => ({ ...current, page: 1, ...patch }));
  const filtered = Boolean(query.recordId || query.userId !== undefined || query.action || query.table || query.range !== "7d");
  const reset = () => {
    setDraftRecord("");
    setRecordError(null);
    setDraftUserId("");
    setUserIdError(null);
    setActorSearch("");
    setDebouncedActorSearch("");
    setQuery({ page: 1, pageSize: query.pageSize, range: "7d" });
  };
  const refresh = () => { setNow(new Date()); list.reload(); summary.reload(); };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!validRecordId(draftRecord)) { setRecordError("Chỉ nhập chữ, số hoặc dấu gạch dưới (tối đa 40 ký tự)."); return; }
    const parsedUserId = parseAuditUserId(draftUserId);
    if (!parsedUserId.valid) { setUserIdError("Mã người dùng phải là số nguyên từ 1 đến 2.147.483.647."); return; }
    setRecordError(null);
    setUserIdError(null);
    set({ recordId: draftRecord.trim().replace(/^#/, "") || undefined, userId: parsedUserId.value });
  };

  const actorOptions = actors.state.phase === "ready" ? actors.state.data.items : [];
  const actorMatch = actorOptions.find((person) => person.user_id === query.userId);
  const selectOptions = [
    { value: "", label: "Tất cả" },
    ...actorOptions.map((person) => ({ value: String(person.user_id), label: `${person.full_name} · ${roleLabel(person.role)} (#${person.user_id})` })),
    ...(query.userId !== undefined && !actorMatch ? [{ value: String(query.userId), label: `Người dùng #${query.userId}` }] : []),
  ];
  const actorName = actorMatch?.full_name;
  const activeFilters = [
    query.recordId && `Mã đối tượng: ${query.recordId}`,
    query.userId !== undefined && `Người thực hiện: ${actorName ?? `#${query.userId}`}`,
    query.action && `Hành động: ${auditActionLabel(query.action)}`,
    query.table && `Đối tượng: ${AUDIT_TABLE_LABELS[query.table]}`,
    `Khoảng thời gian: ${AUDIT_RANGES.find((item) => item.value === query.range)?.label}`,
  ].filter(Boolean) as string[];

  const state = list.state;
  const failure = state.phase === "error" ? describeFailure(state.code, state.status) : null;
  const summaryFailure = summary.state.phase === "error" ? describeFailure(summary.state.code, summary.state.status) : null;
  const actorsFailure = actors.state.phase === "error" ? describeFailure(actors.state.code, actors.state.status) : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">Nhật ký hoạt động</h1>
          <p className="mt-1 max-w-3xl text-sm text-[#5C636A]">
            Các thay đổi quan trọng về quyền tài khoản, cấu hình, trạng thái chuyến, giá tuyến và kho vật tư. Chỉ xem, không sửa hoặc xóa.
            Giao dịch chuyển khoản SePay webhook được ghi nhận ở{" "}
            <Link href="/admin/reconciliation" className="font-semibold text-[#186734] underline underline-offset-2">Đối soát thanh toán</Link>.
          </p>
        </div>
        <button type="button" onClick={refresh} className={buttonOutline}><RefreshCw aria-hidden="true" className="size-4" /> Làm mới</button>
      </div>

      {summaryFailure && (
        <Notice tone="warning" title="Không tải được thống kê nhật ký 7 ngày"
          action={summaryFailure.signIn
            ? <Link href="/staff/login?callbackUrl=/admin/audit" className={buttonOutline}>Đăng nhập lại</Link>
            : <button type="button" onClick={summary.reload} className={cn(buttonOutline, smallButton)}>Thử lại</button>}>
          {summaryFailure.detail ?? "Số liệu tổng hợp tạm thời chưa sẵn sàng."}
        </Notice>
      )}

      <section aria-label="Thống kê nhật ký" className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Summary label="Bản ghi 7 ngày qua" status={summary.state.phase} value={summary.state.phase === "ready" ? summary.state.data.total : null} />
        <Summary label="Thay đổi tài khoản" status={summary.state.phase} value={summary.state.phase === "ready" ? summary.state.data.accounts : null} hint="Đổi vai trò, khóa / mở khóa · 7 ngày" />
        <Summary label="Đổi giá & ghi nhận thủ công" status={summary.state.phase} value={summary.state.phase === "ready" ? summary.state.data.moneyAndPrice : null} hint="Đổi giá tuyến & sự kiện MoneyRecorded (webhook SePay xem ở Đối soát)" />
      </section>

      <form onSubmit={submit} role="search" className="rounded-[5px] border border-[#E0E0E0] bg-white p-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-12">
          <label className="xl:col-span-3">
            <span className="mb-1 block text-xs font-medium text-[#5C636A]">Mã đối tượng</span>
            <span className="relative block">
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#5C636A]" />
              <input value={draftRecord} onChange={(event) => setDraftRecord(event.target.value)} maxLength={41}
                placeholder="Ví dụ 42 hoặc LEADER_RATIO" aria-invalid={recordError ? true : undefined}
                aria-describedby={recordError ? "record-error" : undefined} className={cn(fieldClass, "pl-9", recordError && "border-[#C62828]")} />
            </span>
            {recordError && <span id="record-error" className="mt-1 block text-xs text-[#C62828]">{recordError}</span>}
          </label>
          <div className="space-y-1.5 md:col-span-2 xl:col-span-4">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label>
                <span className="mb-1 block text-xs font-medium text-[#5C636A]">Tìm người thực hiện</span>
                <input value={actorSearch} onChange={(event) => setActorSearch(event.target.value)}
                  placeholder="Tên, email hoặc SĐT..." className={fieldClass} />
              </label>
              <label>
                <span className="mb-1 block text-xs font-medium text-[#5C636A]">Mã người dùng (#ID)</span>
                <input value={draftUserId} onChange={(event) => { setDraftUserId(event.target.value); setUserIdError(null); }}
                  placeholder="Ví dụ 12" inputMode="numeric" aria-invalid={userIdError ? true : undefined}
                  aria-describedby={userIdError ? "user-id-error" : undefined} className={cn(fieldClass, userIdError && "border-[#C62828]")} />
              </label>
            </div>
            {userIdError && <span id="user-id-error" className="block text-xs text-[#C62828]">{userIdError}</span>}
            <Select label="Chọn tài khoản (mọi vai trò)" value={query.userId === undefined ? "" : String(query.userId)}
              onChange={(value) => {
                setDraftUserId(value);
                setUserIdError(null);
                set({ userId: value ? Number(value) : undefined });
              }}
              options={selectOptions} />
            {actors.state.phase === "ready" && actors.state.data.truncated && (
              <p className="text-xs text-[#5C636A]">
                Đang hiển thị {formatCount(actorOptions.length)}/{formatCount(actors.state.data.totalItems)} tài khoản đầu. Nhập tên/email để tìm thêm hoặc nhập Mã người dùng.
              </p>
            )}
          </div>
          <Select label="Hành động" className="xl:col-span-2" value={query.action ?? ""}
            onChange={(value) => set({ action: (value || undefined) as AuditAction | undefined })}
            options={[{ value: "", label: "Tất cả hành động" }, ...AUDIT_ACTIONS.map((item) => ({ value: item, label: auditActionLabel(item) }))]} />
          <Select label="Đối tượng" className="xl:col-span-2" value={query.table ?? ""}
            onChange={(value) => set({ table: (value || undefined) as AuditTable | undefined })}
            options={[{ value: "", label: "Tất cả" }, ...AUDIT_TABLE_FILTERS.map((table) => ({ value: table, label: AUDIT_TABLE_LABELS[table] }))]} />
          <Select label="Khoảng thời gian" className="xl:col-span-1" value={query.range}
            onChange={(value) => set({ range: value as AuditRange })}
            options={AUDIT_RANGES.map((item) => ({ value: item.value, label: item.label }))} />
        </div>
        {actorsFailure && (
          <div className="mt-3">
            <Notice tone="warning" title="Không tải được danh sách người thực hiện"
              action={<button type="button" onClick={actors.reload} className={cn(buttonOutline, smallButton)}>Tải lại danh sách</button>}>
              Bạn vẫn có thể lọc trực tiếp theo ô Mã người dùng (#ID) ở trên.
            </Notice>
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#E0E0E0] pt-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[#5C636A]">Bộ lọc đang bật:</span>
            {activeFilters.map((item) => <span key={item} className="rounded-[5px] border border-[#E0E0E0] bg-[#F8F9FA] px-2 py-1">{item}</span>)}
          </div>
          <div className="flex gap-2">
            <button type="submit" className={cn(buttonOutline, smallButton)}>Tìm</button>
            {filtered && <button type="button" onClick={reset} className={cn(buttonOutline, smallButton, "text-[#186734]")}>Xóa bộ lọc</button>}
          </div>
        </div>
      </form>

      {failure && (
        <Notice tone="danger" title={failure.title === "Không tìm thấy tài khoản" ? "Không tải được nhật ký" : failure.title}
          action={failure.signIn
            ? <Link href="/staff/login?callbackUrl=/admin/audit" className={buttonOutline}>Đăng nhập lại</Link>
            : <button type="button" onClick={refresh} className={buttonOutline}>Thử lại</button>}>
          {state.phase === "error" && state.status === 422 ? "Bộ lọc không hợp lệ. Hãy xóa bộ lọc và thử lại." : failure.detail}
        </Notice>
      )}

      <section aria-label="Danh sách bản ghi" aria-busy={state.phase === "loading"} className="overflow-hidden rounded-[5px] border border-[#E0E0E0] bg-white">
        {state.phase === "loading" ? <SkeletonRows /> : state.phase === "error" ? (
          <EmptyBlock icon={<History className="size-8" />} title="Không tải được danh sách bản ghi"
            action={<button type="button" onClick={refresh} className={buttonOutline}>Thử lại</button>}>
            Kiểm tra lại kết nối hoặc bộ lọc rồi tải lại.
          </EmptyBlock>
        ) : state.data.items.length === 0 ? (
          <EmptyBlock icon={<History className="size-8" />} title="Không có bản ghi phù hợp"
            action={filtered ? <button type="button" onClick={reset} className={buttonOutline}>Xóa bộ lọc</button> : undefined}>
            Thử khoảng thời gian dài hơn hoặc bỏ bớt bộ lọc.
          </EmptyBlock>
        ) : (
          <>
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#E0E0E0] bg-[#F8F9FA] text-xs text-[#5C636A]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Thời gian</th><th className="px-4 py-3 font-semibold">Người thực hiện</th>
                    <th className="px-4 py-3 font-semibold">Hành động</th><th className="px-4 py-3 font-semibold">Đối tượng</th>
                    <th className="px-4 py-3 font-semibold">Thay đổi</th><th className="px-4 py-3 text-right font-semibold"><span className="sr-only">Thao tác</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E0E0E0]">
                  {state.data.items.map((item) => (
                    <tr key={item.log_id} className={cn("hover:bg-[#F8F9FA]", selected?.log_id === item.log_id && "bg-[#E8F5E9]/40")}>
                      <td className="whitespace-nowrap px-4 py-3 text-[#5C636A]">{auditTime(item.created_at)}</td>
                      <td className="px-4 py-3"><ActorText item={item} /></td>
                      <td className="px-4 py-3 font-medium">{auditActionLabel(item.action)}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-[#5C636A]">{auditObjectLabel(item)}</td>
                      <td className="px-4 py-3"><ChangeText item={item} /></td>
                      <td className="px-4 py-3 text-right">
                        <button type="button" onClick={() => setSelected(item)} className={cn(buttonOutline, smallButton, "text-[#186734]")}
                          aria-label={`Xem chi tiết bản ghi #${item.log_id}`}>Xem</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="divide-y divide-[#E0E0E0] lg:hidden">
              {state.data.items.map((item) => (
                <li key={item.log_id}>
                  <button type="button" onClick={() => setSelected(item)} className="block w-full p-4 text-left hover:bg-[#F8F9FA]">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold">{auditActionLabel(item.action)}</p>
                      <span className="shrink-0 text-xs text-[#5C636A]">{auditTime(item.created_at)}</span>
                    </div>
                    <p className="mt-1 text-xs text-[#5C636A]">{item.actor_name} · {auditObjectLabel(item)}</p>
                    <p className="mt-1 text-sm"><ChangeText item={item} /></p>
                  </button>
                </li>
              ))}
            </ul>
            <Pagination page={state.data.pagination.page} totalPages={state.data.pagination.totalPages}
              totalItems={state.data.pagination.totalItems} pageSize={query.pageSize} noun="bản ghi"
              onPage={(page) => setQuery((current) => ({ ...current, page }))} onPageSize={(pageSize) => set({ pageSize })} />
          </>
        )}
      </section>

      {selected && <AuditDetail item={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}

function AuditDetail({ item, onClose }: { item: AuditItem; onClose: () => void }) {
  const change = describeAuditChange(item);
  const link = OBJECT_LINKS[item.table_name];
  return (
    <Drawer labelledBy="audit-detail-title" onClose={onClose}
      title={<><p className="text-xs text-[#5C636A]">Nhật ký hoạt động</p><h2 id="audit-detail-title" className="text-base font-bold">Chi tiết bản ghi #{item.log_id}</h2></>}
      footer={<button type="button" onClick={onClose} className={cn(buttonOutline, "w-full")}>Đóng</button>}>
      <div className="space-y-4 text-sm">
        <div className="rounded-[5px] border border-[#E0E0E0] p-4">
          <p className="mb-2 text-xs font-medium text-[#5C636A]">Người thực hiện</p>
          <div className="flex items-center gap-3">
            <Avatar name={item.actor_name} size="lg" />
            <div className="min-w-0">
              <p className="font-bold">{item.actor_name}</p>
              <p className="mt-0.5 text-xs text-[#5C636A]">
                {item.user_id === null
                  ? "Hệ thống / tự động"
                  : `Mã người dùng #${item.user_id}${isAutomatic(item) ? " · thao tác tự động" : ""}`}
              </p>
            </div>
          </div>
        </div>

        <dl className="divide-y divide-[#E0E0E0] rounded-[5px] border border-[#E0E0E0]">
          <Row label="Thời gian">{auditTime(item.created_at, true)} <span className="text-[#5C636A]">(giờ Việt Nam)</span></Row>
          <Row label="Hành động">
            <span className="flex flex-wrap items-center justify-end gap-2">
              <Tag tone="success">{auditActionLabel(item.action)}</Tag><code className="text-xs text-[#5C636A]">{item.action}</code>
            </span>
          </Row>
          <Row label="Đối tượng">
            <span className="flex flex-wrap items-center justify-end gap-2">
              <span className="font-medium">{auditObjectLabel(item)}</span>
              <span className="text-xs text-[#5C636A]">bảng {item.table_name}</span>
              {link && <Link href={link.href} className={cn(buttonOutline, smallButton)}>{link.label}</Link>}
            </span>
          </Row>
        </dl>

        <div className="rounded-[5px] border border-[#E0E0E0] p-4">
          <p className="mb-3 text-xs font-medium text-[#5C636A]">Thay đổi</p>
          {change.before !== undefined ? (
            <>
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
                <div className="rounded-[5px] border border-[#E0E0E0] bg-[#FAFAFA] p-3 text-center">
                  <p className="text-xs text-[#5C636A]">Trước</p><p className="mt-1 font-medium">{change.before}</p>
                </div>
                <ArrowRight aria-label="thành" className="size-5 text-[#5C636A]" />
                <div className="rounded-[5px] border border-[#186734] bg-[#F4FBF7] p-3 text-center">
                  <p className="text-xs font-medium text-[#186734]">Sau</p><p className="mt-1 font-semibold text-[#186734]">{change.after}</p>
                </div>
              </div>
              {isAutomatic(item) && <p className="mt-3 text-xs text-[#5C636A]">{change.summary}</p>}
            </>
          ) : (
            <p className="font-medium">{change.summary}</p>
          )}
        </div>

        <p className="rounded-[5px] border border-[#E0E0E0] bg-[#F5F5F5] p-3 text-xs text-[#4B5563]">
          Nhật ký chỉ xem, không sửa hoặc xóa được. Giao dịch thanh toán từ webhook SePay được lưu ở mục Đối soát; hệ thống không lưu mật khẩu hay thông tin ngân hàng trong nhật ký.
        </p>
      </div>
    </Drawer>
  );
}

function ActorText({ item }: { item: AuditItem }) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span className="font-medium">{item.actor_name}</span>
      {isAutomatic(item) && <Tag tone="neutral">Tự động</Tag>}
    </span>
  );
}

function ChangeText({ item }: { item: AuditItem }) {
  const change = describeAuditChange(item);
  if (change.before === undefined) return <span className="font-medium">{change.summary}</span>;
  return (
    <span>
      <span className="text-[#5C636A]">{change.before}</span><span aria-hidden="true" className="mx-1 text-[#9CA3AF]">→</span>
      <span className="sr-only"> thành </span><span className="font-medium">{change.after}</span>
    </span>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 p-3.5">
      <dt className="shrink-0 text-[#5C636A]">{label}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}

function Summary({ label, value, status, hint }: { label: string; value: number | null; status: "loading" | "ready" | "error"; hint?: string }) {
  return (
    <div className="rounded-[5px] border border-[#E0E0E0] bg-white p-4">
      <p className="text-sm text-[#5C636A]">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums">
        {value !== null ? formatCount(value) : status === "loading"
          ? <span role="status" aria-label="Đang tải" className="inline-block h-7 w-16 animate-pulse rounded-[5px] bg-neutral-200" />
          : <span aria-label="Không tải được">—</span>}
      </p>
      {hint && <p className="mt-1 text-xs text-[#5C636A]">{hint}</p>}
    </div>
  );
}

function Select({ label, value, onChange, options, className }: {
  label: string; value: string; onChange: (value: string) => void; options: { value: string; label: string }[]; className?: string;
}) {
  return (
    <label className={className}>
      <span className="mb-1 block text-xs font-medium text-[#5C636A]">{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)} className={fieldClass}>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>
  );
}
