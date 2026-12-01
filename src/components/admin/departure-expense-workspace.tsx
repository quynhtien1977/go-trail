"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { useRef, useState, type FormEvent } from "react";
import { buttonOutline, Notice } from "@/components/accounts/ui-parts";
import { StaffDepartureSelect } from "@/components/staff-ops/departure-select";
import { Pager, SelectField } from "@/components/staff-ops/shared";
import { BackLink } from "@/components/ui/back-link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLoad } from "@/components/accounts/use-load";
import { formatDate, request, AccountClientError } from "@/lib/customer-account-ui";
import { formatMoney } from "@/lib/admin-insights-ui";
import { generateSupplyIdempotencyKey } from "@/lib/supply-ui";
import { createExpenseSchema, expenseTypes, type DepartureExpenseDto, type DepartureExpensesDto } from "@/schemas/expense";
import type { DepartureOptionDto } from "@/schemas/departure";

const labels = { Staff: "Thù lao nhân sự", Fuel: "Nhiên liệu", Toll: "Phí cầu đường", Other: "Chi phí chuyến khác" } as const;
const endpoint = "/api/admin/departure-costs";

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
  const [revoked, setRevoked] = useState(false);
  if (revoked) return <ExpenseSignIn />;
  return (
    <div className="space-y-5">
      <BackLink href="/admin/statistics">Về thống kê</BackLink>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Chi phí vận hành</h1>
        <div className="flex flex-wrap gap-2">
          <Link href="/staff?tab=fleet" className={buttonOutline}>Ghi bảo dưỡng</Link>
          <Link href="/staff/supplies/receipts" className={buttonOutline}>Duyệt phiếu nhập</Link>
        </div>
      </div>
      <section className="space-y-4 rounded-[5px] border border-[#E0E0E0] bg-white p-4 sm:p-5" aria-labelledby="expense-trip-title">
        <h2 id="expense-trip-title" className="text-base font-bold">Phí chuyến và nhân sự</h2>
        <StaffDepartureSelect id="expense-departure" value={departure} onSelect={setDeparture} />
        {departure && <TripExpenses key={departure.departure_id} departureId={departure.departure_id}
          onUnauthorized={() => setRevoked(true)} />}
      </section>
    </div>
  );
}

function TripExpenses({ departureId, onUnauthorized }: { departureId: number; onUnauthorized: () => void }) {
  const [page, setPage] = useState(1);
  const [type, setType] = useState<(typeof expenseTypes)[number]>("Fuel");
  const [staff, setStaff] = useState("");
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
    if (busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const body = { departure_id: departureId, cost_type: type, staff_id: type === "Staff" ? Number(staff) : null,
      amount: String(fields.get("amount") ?? "").trim(), description: String(fields.get("description") ?? "").trim() };
    const fingerprint = JSON.stringify(body);
    const key = attempt.current?.form === fingerprint ? attempt.current.key : generateSupplyIdempotencyKey();
    const parsed = createExpenseSchema.safeParse({ ...body, idempotency_key: key });
    setSaved(false);
    if (!parsed.success) { setFailure("Kiểm tra số tiền, nội dung và nhân viên được chọn."); return; }
    attempt.current = { form: fingerprint, key };
    setFailure("");
    setBusy(true);
    try {
      await request<DepartureExpenseDto>(endpoint, undefined, parsed.data, "POST");
      attempt.current = null;
      form.reset();
      setSaved(true);
      setPage(1);
      load.reload();
    } catch (error) {
      if (error instanceof AccountClientError && error.status === 401) onUnauthorized();
      else setFailure(error instanceof Error ? error.message : "Chưa lưu được chi phí.");
    } finally { setBusy(false); }
  }

  return (
    <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,300px)_minmax(0,1fr)]">
      <form method="post" onSubmit={save} className="space-y-3" aria-label="Ghi chi phí chuyến">
        <SelectField id="expense-type" label="Loại chi phí" value={type}
          onChange={value => { setType(value as typeof type); setStaff(""); }} disabled={busy}
          options={expenseTypes.map(value => ({ value, label: labels[value] }))} />
        {type === "Staff" && <SelectField id="expense-staff" label="Nhân viên được phân công" value={staff} onChange={setStaff}
          disabled={busy || !data?.staff.length} options={[
            { value: "", label: data?.staff.length ? "Chọn nhân viên" : "Chuyến chưa có nhân viên" },
            ...(data?.staff.map(item => ({ value: String(item.staff_id), label: `${item.full_name} · #${item.staff_id}` })) ?? []),
          ]} />}
        <Input id="expense-amount" name="amount" label="Số tiền (₫)" inputMode="numeric" pattern="[1-9][0-9]{0,13}" maxLength={14} required disabled={busy} />
        <Input id="expense-description" name="description" label="Nội dung khoản chi" maxLength={300} required disabled={busy} />
        {failure && <p role="alert" className="text-sm text-red-700">{failure}</p>}
        {saved && <p role="status" className="text-sm text-green-800">Đã ghi chi phí.</p>}
        <Button type="submit" variant="brand" disabled={!data || (type === "Staff" && !staff)} isLoading={busy}>Ghi chi phí</Button>
      </form>
      <div className="min-w-0 space-y-3">
        {load.state.phase === "loading" && <p role="status" className="text-sm text-neutral-600">Đang tải chi phí chuyến…</p>}
        {load.state.phase === "error" && <Notice tone="danger" title="Không tải được chi phí"
          action={<button type="button" className={buttonOutline} onClick={load.reload}>Thử lại</button>} />}
        {data && <>
          <p className="text-sm font-semibold">Tổng chi phí chuyến <span className="tabular-nums">{formatMoney(data.total)}</span></p>
          {data.items.length ? <div role="region" aria-label="Danh sách khoản chi" tabIndex={0}
            className="overflow-x-auto rounded-[5px] border border-[#E0E0E0] focus-visible:outline-2">
            <table className="w-full text-left text-sm sm:min-w-[480px]">
              <thead className="bg-[#F8F9FA]"><tr>
                <th scope="col" className="px-3 py-2">Loại chi</th>
                <th scope="col" className="hidden px-3 py-2 sm:table-cell">Nội dung</th>
                <th scope="col" className="hidden px-3 py-2 sm:table-cell">Ngày ghi</th>
                <th scope="col" className="px-3 py-2 text-right">Số tiền</th>
              </tr></thead>
              <tbody className="divide-y divide-[#E0E0E0]">
                {data.items.map(item => <tr key={item.cost_id}>
                  <th scope="row" className="px-3 py-2 font-semibold">
                    {labels[item.cost_type]}{item.staff && <span className="block text-xs font-normal text-neutral-600">{item.staff.full_name}</span>}
                    <span className="mt-1 block wrap-anywhere text-xs font-normal text-neutral-600 sm:hidden">{item.description}</span>
                    <span className="mt-1 block text-xs font-normal text-neutral-600 sm:hidden">{formatDate(item.created_at)}</span>
                  </th>
                  <td className="hidden wrap-anywhere px-3 py-2 sm:table-cell">{item.description}</td>
                  <td className="hidden whitespace-nowrap px-3 py-2 sm:table-cell">{formatDate(item.created_at)}</td>
                  <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{formatMoney(item.amount)}</td>
                </tr>)}
              </tbody>
            </table>
          </div> : <p className="text-sm text-neutral-600">Chưa có khoản chi cho chuyến này.</p>}
          <Pager label="Chi phí chuyến" {...data.pagination} onChange={setPage} disabled={busy} />
        </>}
      </div>
    </div>
  );
}
