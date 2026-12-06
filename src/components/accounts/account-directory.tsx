"use client";

import { Pagination } from "@/components/ui/pagination";

import { openRecordFromRow, recordRowClass } from "@/components/ui/record-activation";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useSession } from "next-auth/react";
import { ChevronRight, ExternalLink, IdCard, Lock, LockOpen, Pencil, Plus, RefreshCw, ShieldCheck, Trash2, UserCog } from "lucide-react";
import type { Role } from "@/schemas/auth";
import { createInternalAccountSchema, internalAccountRoles, internalProfileFields, updateInternalAccountSchema, type InternalAccountPatch } from "@/schemas/admin";
import { cn } from "@/lib/utils";
import {
  PAGE_SIZES,
  ROLES, ROLE_LABELS, STATUS_LABELS, accountActions, createAccountSource, describeFailure,
  directoryCapabilities, formatDate, internalAccountClient, roleOptions,
  type AccessResult, type AccountMutation, type AccountQuery, type AccountRow, type AccountSource, type AccountStatus,
} from "@/lib/customer-account-ui";
import {
  Avatar, Dialog, Drawer, EmptyBlock, Notice, RoleTag, SkeletonRows, Spinner, StatusTag,
  buttonDanger, buttonGreen, buttonOutline, buttonOutlineDanger, buttonOutlineGreen, buttonYellow, smallButton,
} from "./ui-parts";
import { useLoad } from "./use-load";
import { useAccountSubmit } from "./use-account-submit";
import { RemoveAccountDialog } from "./remove-account-dialog";
import { filterControlClass as input, filterFieldClass } from "@/components/ui/filter-toolbar";
import { FilterBar, FilterSelect } from "@/components/ui/filter-actions";
import { Input } from "@/components/ui/input";


type Pending = { kind: Exclude<AccountMutation, "create">; account: AccountRow };

export function AccountDirectory() {
  const { data: session, status: sessionStatus } = useSession();
  const caps = directoryCapabilities(session?.user?.role);
  const actorId = session?.user?.user_id ?? null;
  const [source] = useState<AccountSource>(createAccountSource);
  const [query, setQuery] = useState<AccountQuery>({ page: 1, pageSize: 20, status: "Active" });
  const [search, setSearch] = useState("");
  const [draftRole, setDraftRole] = useState<AccountQuery["role"]>(query.role);
  const [draftStatus, setDraftStatus] = useState<AccountQuery["status"]>(query.status);
  const [detailId, setDetailId] = useState<number | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const enabled = sessionStatus === "authenticated" && caps.canManageAccounts;

  const list = useLoad(enabled ? JSON.stringify([actorId, session?.user?.auth_version, query, revision]) : null, (signal) => source.list(query, signal));

  if (sessionStatus === "loading") return <SkeletonRows />;
  if (!caps.canManageAccounts) {
    return <Notice tone="danger" title="Bạn không có quyền quản lý tài khoản">Trang này chỉ dành cho quản trị viên.</Notice>;
  }

  const data = list.state.data;
  const failure = list.state.phase === "error" ? describeFailure(list.state.code, list.state.status) : null;
  const detail = detailId === null ? null : data?.items.find((row) => row.user_id === detailId) ?? null;
  const canWrite = enabled && !failure?.signIn && !(list.state.phase === "error" && list.state.status === 403);

  function onSearch() {
    setQuery((current) => ({ ...current, page: 1, q: search.trim() || undefined, role: draftRole, status: draftStatus }));
  }
  function resetFilters() {
    setSearch("");
    setDraftRole(undefined);
    setDraftStatus(undefined);
    setQuery(current => ({ page: 1, pageSize: current.pageSize }));
  }
  function afterChange(message: string) {
    setPending(null);
    setNotice(message);
    setRevision((value) => value + 1);
  }
  function afterCreate(account: AccessResult) {
    setCreating(false);
    setSearch(account.email);
    setQuery((current) => ({ page: 1, pageSize: current.pageSize, status: "Active", role: account.role, q: account.email }));
    setDraftRole(account.role);
    setDraftStatus("Active");
    afterChange(`Đã tạo tài khoản ${account.full_name}`);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[#263449]">Quản lý tài khoản</h1>
          <p className="mt-1 text-sm text-[#3D4E66]">Quản lý thông tin và quyền đăng nhập của khách hàng, nhân sự nội bộ.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={list.reload} disabled={list.state.phase === "loading"} className={buttonOutline}>
            <RefreshCw aria-hidden="true" className={cn("size-4", list.state.phase === "loading" && "animate-spin motion-reduce:animate-none")} /> Làm mới
          </button>
          <button type="button" className={buttonYellow} disabled={!canWrite} onClick={() => setCreating(true)}>
            <Plus aria-hidden="true" className="size-4" /> Tạo tài khoản nội bộ
          </button>
        </div>
      </div>


      {notice && <Notice tone="info" title={notice} />}

      <FilterBar label="Lọc tài khoản" onApply={onSearch} onReset={resetFilters}>
        <label className={filterFieldClass}>
          Tìm tài khoản
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} maxLength={100}
            placeholder="Tên hoặc email" className={input} />
        </label>
        <FilterSelect label="Vai trò" value={draftRole ?? ""}
          onChange={event => setDraftRole((event.target.value || undefined) as AccountQuery["role"])}
          options={[{ value: "", label: "Tất cả vai trò" }, ...ROLES.map(value => ({ value, label: ROLE_LABELS[value] }))]} />
        <FilterSelect label="Trạng thái" value={draftStatus ?? ""}
          onChange={event => setDraftStatus((event.target.value || undefined) as AccountQuery["status"])}
          options={[{ value: "", label: "Tất cả trạng thái" }, { value: "Active", label: "Đang hoạt động" },
            { value: "Locked", label: "Đã khóa" }]} />
      </FilterBar>

      <section aria-label="Danh sách tài khoản" className="overflow-hidden rounded-[8px] border border-[#D8E2EF] bg-white">
        {failure && !data ? (
          <div className="p-4"><Notice tone="danger" title={failure.title}
            action={failure.signIn ? <Link href="/staff/login" className={buttonOutline}>Đăng nhập lại</Link>
              : failure.retryable ? <button type="button" onClick={list.reload} className={buttonOutline}>Thử lại</button> : undefined}>{failure.detail}</Notice></div>
        ) : !data ? (
          <SkeletonRows />
        ) : data.items.length === 0 ? (
          <EmptyBlock icon={<IdCard aria-hidden="true" className="size-10" />} title="Không tìm thấy tài khoản phù hợp"
            action={<button type="button" className={buttonOutline}
              onClick={resetFilters}>Xem toàn bộ</button>}>
            Thử đổi từ khóa, vai trò hoặc trạng thái.
          </EmptyBlock>
        ) : (
          <>
            <AccountTable rows={data.items} actorId={actorId} onDetail={setDetailId} onAction={setPending} />
            <AccountCards rows={data.items} actorId={actorId} onDetail={setDetailId} onAction={setPending} />
            <Pagination page={data.pagination.page} totalPages={data.pagination.totalPages} totalItems={data.pagination.totalItems}
              pageSize={data.pagination.pageSize} pageSizes={PAGE_SIZES} label="Phân trang tài khoản" noun="tài khoản"
              onChange={(page) => setQuery((current) => ({ ...current, page }))}
              onPageSize={(pageSize) => setQuery((current) => ({ ...current, page: 1, pageSize }))} />
          </>
        )}
      </section>

      {detail && <AccountDetailDrawer account={detail} actorId={actorId} onClose={() => setDetailId(null)}
        onAction={(action) => { setDetailId(null); setPending(action); }} />}

      {canWrite && creating && <InternalAccountEditor onClose={() => setCreating(false)} onDone={afterCreate} />}
      {canWrite && pending?.kind === "edit" && (
        <InternalAccountEditor key={pending.account.user_id} account={pending.account} onClose={() => setPending(null)}
          onDone={(account) => afterChange(`Đã cập nhật tài khoản ${account.full_name}`)} />
      )}
      {canWrite && pending?.kind === "delete" && (
        <RemoveAccountDialog account={pending.account} onClose={() => setPending(null)}
          onDone={() => {
            if (data?.items.length === 1 && query.page > 1) setQuery(current => ({ ...current, page: current.page - 1 }));
            afterChange(`Đã xóa tài khoản ${pending.account.full_name}`);
          }} />
      )}

      {canWrite && pending?.kind === "role" && (
        <RoleDialog account={pending.account} source={source} onClose={() => setPending(null)}
          onDone={(role) => afterChange(`Đã đổi vai trò của ${pending.account.full_name} thành ${ROLE_LABELS[role]}`)} />
      )}
      {canWrite && (pending?.kind === "lock" || pending?.kind === "unlock") && (
        <LockDialog account={pending.account} source={source} locking={pending.kind === "lock"} onClose={() => setPending(null)}
          onDone={() => afterChange(pending.kind === "lock" ? `Đã khóa tài khoản ${pending.account.full_name}` : `Đã mở khóa tài khoản ${pending.account.full_name}`)} />
      )}
    </div>
  );
}

type RowProps = { rows: AccountRow[]; actorId: number | null; onDetail: (id: number) => void; onAction: (pending: Pending) => void };

// Three fixed-width slots (detail · role · lock) so every row lines up regardless of which actions apply.
// A blocked role change keeps its slot as a disabled button with the reason as tooltip and accessible description.
function RowActions({ account, actorId, onDetail, onAction, compact }: { account: AccountRow; actorId: number | null; onDetail: (id: number) => void; onAction: (pending: Pending) => void; compact?: boolean }) {
  const actions = accountActions(account, actorId);
  const hintId = `role-hint-${account.user_id}`;
  return (
    <div className={cn("grid items-center gap-2",
      compact ? "grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]" : "grid-cols-[112px_104px_92px] justify-end")}>
      <button type="button" data-record onClick={() => onDetail(account.user_id)}
        className={cn("inline-flex min-h-9 items-center gap-1 whitespace-nowrap text-sm font-semibold text-[#2458A6] hover:text-[#1A4280] hover:underline",
          compact ? "justify-start" : "justify-end")}>
        Xem chi tiết <ChevronRight aria-hidden="true" className="size-4" />
      </button>
      {actions.isSelf ? (
        <span className="col-span-2 text-right text-xs text-[#3D4E66]">
          Tài khoản của bạn
        </span>
      ) : (
        <>
          <button type="button" disabled={!actions.canChangeRole} onClick={() => onAction({ kind: "role", account })}
            title={actions.roleChangeHint ?? undefined} aria-describedby={actions.roleChangeHint ? hintId : undefined}
            className={cn(buttonOutline, smallButton, "w-full px-2")}>
            Đổi vai trò
          </button>
          {actions.roleChangeHint && <span id={hintId} className="sr-only">{actions.roleChangeHint}</span>}
          {account.status === "Active" ? (
            <button type="button" onClick={() => onAction({ kind: "lock", account })} className={cn(buttonOutlineDanger, smallButton, "w-full px-2")}>Khóa</button>
          ) : (
            <button type="button" onClick={() => onAction({ kind: "unlock", account })} className={cn(buttonOutlineGreen, smallButton, "w-full px-2")}>Mở khóa</button>
          )}
        </>
      )}
    </div>
  );
}

function NameCell({ account, actorId }: { account: AccountRow; actorId: number | null }) {
  return (
    <div className="flex w-full min-w-0 flex-1 items-center gap-3">
      <Avatar name={account.full_name} />
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 font-bold text-[#263449]">
          <span className="truncate">{account.full_name}</span>
          {account.user_id === actorId && <span className="rounded-[5px] bg-[#E8EEF8] px-1.5 text-xs font-medium text-[#2458A6]">Bạn</span>}
        </p>
        <p className="truncate text-xs text-[#3D4E66]">{account.email}</p>
      </div>
    </div>
  );
}

function AccountTable({ rows, actorId, onDetail, onAction }: RowProps) {
  return (
    <div className="hidden overflow-x-auto xl:block">
      <table className="w-full min-w-[820px] text-left text-sm">
        <thead className="border-b border-[#163669] bg-[#1A4280] text-xs font-semibold text-white">
          <tr>
            <th scope="col" className="px-4 py-3">Tài khoản</th>
            <th scope="col" className="px-4 py-3">Vai trò</th>
            <th scope="col" className="px-4 py-3 text-center">Trạng thái</th>
            <th scope="col" className="px-4 py-3">Ngày tạo</th>
            <th scope="col" className="px-4 py-3 text-right">Thao tác</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#E8EEF8]">
          {rows.map((account) => (
            <tr key={account.user_id} className={cn("bg-white even:bg-[#F7FAFE] hover:bg-[#EEF4FC]", recordRowClass)} onClick={openRecordFromRow}>
              <td className="px-4 py-3"><NameCell account={account} actorId={actorId} /></td>
              <td className="px-4 py-3"><RoleTag role={account.role} /></td>
              <td className="px-4 py-3 text-center"><StatusTag status={account.status} /></td>
              <td className="whitespace-nowrap px-4 py-3 text-[#3D4E66]">{formatDate(account.created_at)}</td>
              <td className="w-[340px] px-4 py-3">
                <RowActions account={account} actorId={actorId} onDetail={onDetail} onAction={onAction} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AccountCards({ rows, actorId, onDetail, onAction }: RowProps) {
  return (
    <ul className="divide-y divide-[#E8EEF8] xl:hidden">
      {rows.map((account) => {
        const actions = accountActions(account, actorId);
        return (
          <li key={account.user_id} className={cn("space-y-3 p-4 hover:bg-[#EEF4FC]", recordRowClass)} onClick={openRecordFromRow}>
            <div className="flex flex-col items-start gap-2 min-[440px]:flex-row min-[440px]:justify-between">
              <NameCell account={account} actorId={actorId} />
              <RoleTag role={account.role} />
            </div>
            <div className="flex items-center gap-2 text-xs text-[#3D4E66]">
              <StatusTag status={account.status} /> Tạo {formatDate(account.created_at)}
            </div>
            <RowActions account={account} actorId={actorId} onDetail={onDetail} onAction={onAction} compact />
            {actions.roleChangeHint && !actions.isSelf && <p className="text-xs text-[#3D4E66]">Không đổi được vai trò: {actions.roleChangeHint.toLowerCase()}.</p>}
          </li>
        );
      })}
    </ul>
  );
}

function AccountDetailDrawer({ account, actorId, onClose, onAction }: { account: AccountRow; actorId: number | null; onClose: () => void; onAction: (pending: Pending) => void }) {
  const actions = accountActions(account, actorId);
  return (
    <Drawer labelledBy="account-detail-title" onClose={onClose}
      title={<div className="flex items-center gap-3">
        <Avatar name={account.full_name} size="lg" />
        <div className="min-w-0">
          <h2 id="account-detail-title" className="truncate text-base font-bold">{account.full_name}</h2>
          <div className="mt-1 flex flex-wrap gap-1.5"><RoleTag role={account.role} /><StatusTag status={account.status} /></div>
        </div>
      </div>}
      footer={<div className="flex justify-end"><button type="button" onClick={onClose} className={buttonOutline}>Đóng</button></div>}>
      <div className="space-y-5">
        <dl className="divide-y divide-[#E8EEF8] rounded-[8px] border border-[#D8E2EF] bg-[#F3F6FB]/75 px-3 text-sm">
          {[
            ["Email", account.email || "Chưa có"],
            ["Số điện thoại", account.phone || "Chưa có"],
            ["Vai trò", ROLE_LABELS[account.role]],
            ["Trạng thái", STATUS_LABELS[account.status]],
            ["Ngày tạo tài khoản", formatDate(account.created_at)],
          ].map(([label, value]) => (
            <div key={label} className="flex justify-between gap-3 py-2.5">
              <dt className="text-[#3D4E66]">{label}</dt>
              <dd className="min-w-0 break-all text-right font-medium text-[#263449]">{value}</dd>
            </div>
          ))}
        </dl>

        {account.has_staff_profile && (
          <div className="rounded-[8px] border border-[#D8E2EF] bg-[#E8EEF8]/55 p-3 text-sm text-[#263449]">
            <p className="font-bold">Hồ sơ nhân sự</p>
            <p className="mt-1">Tài khoản này gắn với hồ sơ nhân sự Leader nên không thể đổi vai trò tại đây.</p>
          </div>
        )}
        {account.role === "Customer" && (
          <Link href="/staff/customers" className={cn(buttonOutline, "w-full")}>
            <ExternalLink aria-hidden="true" className="size-4" /> Xem khách hàng và lịch sử đặt vé
          </Link>
        )}

        {(account.role !== "Customer" || !actions.isSelf) && (
          <div className="flex flex-wrap gap-2">
            {account.role !== "Customer" && <button type="button" className={buttonOutline} onClick={() => onAction({ kind: "edit", account })}>
              <Pencil aria-hidden="true" className="size-4" /> Sửa thông tin
            </button>}
            {!actions.isSelf && <button type="button" className={buttonOutlineDanger} onClick={() => onAction({ kind: "delete", account })}>
              <Trash2 aria-hidden="true" className="size-4" /> Xóa
            </button>}
          </div>
        )}

        {actions.isSelf ? (
          <p className="text-sm text-[#5C636A]">Không thể tự thay đổi vai trò hoặc khóa tài khoản của bạn.</p>
        ) : (
          <div className="space-y-2">
            <button type="button" disabled={!actions.canChangeRole} onClick={() => onAction({ kind: "role", account })} className={cn(buttonOutline, "w-full")}>
              <UserCog aria-hidden="true" className="size-4" /> Đổi vai trò
            </button>
            {actions.roleChangeHint && <p className="text-xs text-[#5C636A]">{actions.roleChangeHint}</p>}
            {account.status === "Active" ? (
              <button type="button" onClick={() => onAction({ kind: "lock", account })} className={cn(buttonOutlineDanger, "w-full")}>
                <Lock aria-hidden="true" className="size-4" /> Khóa tài khoản
              </button>
            ) : (
              <button type="button" onClick={() => onAction({ kind: "unlock", account })} className={cn(buttonOutlineGreen, "w-full")}>
                <LockOpen aria-hidden="true" className="size-4" /> Mở khóa tài khoản
              </button>
            )}
            <p className="text-xs text-[#5C636A]">Khóa tài khoản sẽ đăng xuất người dùng khỏi mọi thiết bị.</p>
          </div>
        )}
      </div>
    </Drawer>
  );
}

function InternalAccountEditor({ account, onClose, onDone }: {
  account?: AccountRow; onClose: () => void; onDone: (value: AccessResult) => void;
}) {
  const [role, setRole] = useState<(typeof internalAccountRoles)[number]>("RouteMgr");
  const [invalid, setInvalid] = useState(false);
  const { busy, failure, run } = useAccountSubmit(account ? "edit" : "create");
  const title = account ? "Sửa tài khoản nội bộ" : "Tạo tài khoản nội bộ";

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const fields = { email: String(form.get("email") ?? ""), full_name: String(form.get("full_name") ?? ""), phone: String(form.get("phone") ?? "") };
    if (account) {
      const patch: InternalAccountPatch = {};
      for (const field of internalProfileFields) if (fields[field].trim() !== account[field]) patch[field] = fields[field];
      const parsed = updateInternalAccountSchema.safeParse(patch);
      setInvalid(!parsed.success);
      if (parsed.success) void run(async () => onDone(await internalAccountClient.update(account.user_id, parsed.data)));
    } else {
      const parsed = createInternalAccountSchema.safeParse({ ...fields, role, password: String(form.get("password") ?? "") });
      setInvalid(!parsed.success);
      if (parsed.success) void run(async () => onDone(await internalAccountClient.create(parsed.data)));
    }
  }

  return (
    <Drawer title={title} onClose={onClose} busy={busy} footer={<div className="flex flex-wrap justify-end gap-2">
      <button type="button" className={buttonOutline} disabled={busy} onClick={onClose}>Hủy</button>
      <button type="submit" form="internal-account-editor" className={buttonYellow} disabled={busy}>
        {busy && <Spinner />}{account ? "Lưu thay đổi" : "Tạo tài khoản"}
      </button>
    </div>}>
      <form id="internal-account-editor" onSubmit={submit} className="space-y-4">
        <Input id="internal-account-name" name="full_name" label="Họ và tên" defaultValue={account?.full_name}
          minLength={2} maxLength={100} required disabled={busy} />
        <Input id="internal-account-email" name="email" type="email" label="Email đăng nhập" defaultValue={account?.email}
          helperText={account ? "Đổi email sẽ yêu cầu người dùng đăng nhập lại." : undefined}
          maxLength={254} required disabled={busy} />
        <Input id="internal-account-phone" name="phone" type="tel" label="Số điện thoại" defaultValue={account?.phone}
          maxLength={16} required disabled={busy} />
        {!account && <>
          <label className="block space-y-1 text-sm font-semibold">
            <span>Vai trò</span>
            <select className={input} value={role} disabled={busy} onChange={event => setRole(event.target.value as typeof role)}>
              {internalAccountRoles.map(value => <option key={value} value={value}>{ROLE_LABELS[value]}</option>)}
            </select>
          </label>
          {role === "Leader" && <p className="text-sm text-[#5C636A]">Hồ sơ Leader sẽ được tạo cùng tài khoản.</p>}
          <Input id="internal-account-password" name="password" type="password" autoComplete="new-password" label="Mật khẩu"
            helperText="Ít nhất 6 ký tự." minLength={6} maxLength={72} required disabled={busy} />
        </>}
        {invalid && <Notice tone="danger" title="Kiểm tra các thông tin vừa nhập">
          {account ? "Cần có thông tin hợp lệ đã thay đổi." : "Kiểm tra email, số điện thoại và độ dài mật khẩu."}
        </Notice>}
        {failure && <Notice tone="danger" title={failure.title}>{failure.detail}</Notice>}
      </form>
    </Drawer>
  );
}

function RoleDialog({ account, source, onClose, onDone }: { account: AccountRow; source: AccountSource; onClose: () => void; onDone: (role: Role) => void }) {
  const [role, setRole] = useState<Role>(account.role);
  const { busy, failure, run } = useAccountSubmit("role");
  const options = roleOptions(account);
  return (
    <Dialog labelledBy="role-dialog-title" busy={busy} onClose={onClose}
      title={<><ShieldCheck aria-hidden="true" className="size-5 text-[#2458A6]" /> Đổi vai trò</>}
      actions={<>
        <button type="button" onClick={onClose} disabled={busy} className={buttonOutline}>Hủy</button>
        <button type="button" disabled={busy || role === account.role} className={buttonYellow}
          onClick={() => run(async () => { await source.updateAccess(account.user_id, { role }); onDone(role); })}>
          {busy && <Spinner />} Lưu vai trò
        </button>
      </>}>
      <p className="text-sm text-[#3D4E66]">Tài khoản: <span className="font-semibold text-[#263449]">{account.full_name}</span> ({account.email}) · Vai trò hiện tại: <span className="font-semibold text-[#263449]">{ROLE_LABELS[account.role]}</span></p>
      <fieldset className="space-y-2">
        <legend className="sr-only">Chọn vai trò mới</legend>
        {options.map((option) => (
          <label key={option.role} className={cn("flex items-start gap-3 rounded-[6px] border p-3 transition-colors",
            option.disabled ? "cursor-not-allowed border-[#D8E2EF] bg-[#F3F6FB] text-[#3D4E66]"
              : role === option.role ? "cursor-pointer border-[#2458A6] bg-[#E8EEF8]/65" : "cursor-pointer border-[#D8E2EF] hover:bg-[#EEF4FC]")}>
            <input type="radio" name="role" value={option.role} checked={role === option.role} disabled={option.disabled || busy}
              onChange={() => setRole(option.role)} className="mt-1 size-4 accent-[#2458A6]" />
            <span>
              <span className="block text-sm font-semibold text-[#263449]">{option.label}{option.current && " (hiện tại)"}</span>
              <span className="block text-xs text-[#3D4E66]">{option.description}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <Notice tone="info" title="Người dùng sẽ bị đăng xuất và phải đăng nhập lại với vai trò mới.">
        Hệ thống luôn giữ ít nhất một quản trị viên đang hoạt động.
      </Notice>
      {failure && <Notice tone="danger" title={failure.title}>{failure.detail}</Notice>}
    </Dialog>
  );
}

function LockDialog({ account, source, locking, onClose, onDone }: { account: AccountRow; source: AccountSource; locking: boolean; onClose: () => void; onDone: () => void }) {
  const { busy, failure, run } = useAccountSubmit(locking ? "lock" : "unlock");
  const target: AccountStatus = locking ? "Locked" : "Active";
  return (
    <Dialog labelledBy="lock-dialog-title" busy={busy} onClose={onClose}
      title={<>{locking ? <Lock aria-hidden="true" className="size-5 text-[#C62828]" /> : <LockOpen aria-hidden="true" className="size-5 text-[#186734]" />}
        {locking ? "Khóa tài khoản" : "Mở khóa tài khoản"}</>}
      actions={<>
        <button type="button" onClick={onClose} disabled={busy} className={buttonOutline}>Hủy</button>
        <button type="button" disabled={busy} className={locking ? buttonDanger : buttonGreen}
          onClick={() => run(async () => { await source.updateAccess(account.user_id, { status: target }); onDone(); })}>
          {busy ? <Spinner /> : locking ? <Lock aria-hidden="true" className="size-4" /> : <LockOpen aria-hidden="true" className="size-4" />}
          {locking ? "Khóa tài khoản" : "Mở khóa"}
        </button>
      </>}>
      <div className="flex items-center gap-3">
        <Avatar name={account.full_name} size="lg" />
        <div className="min-w-0">
          <p className="truncate font-bold">{account.full_name}</p>
          <p className="truncate text-sm text-[#5C636A]">{account.email}</p>
        </div>
        <RoleTag role={account.role} />
      </div>
      {locking ? (
        <Notice tone="warning" title="Người dùng sẽ bị đăng xuất khỏi mọi thiết bị">
          Tài khoản không thể đăng nhập cho đến khi được mở khóa. Dữ liệu và lịch sử của tài khoản được giữ nguyên.
        </Notice>
      ) : (
        <p className="text-sm">Sau khi mở khóa, người dùng đăng nhập lại bình thường theo vai trò hiện có. Mật khẩu không thay đổi.</p>
      )}
      {failure && <Notice tone="danger" title={failure.title}>{failure.detail}</Notice>}
    </Dialog>
  );
}
