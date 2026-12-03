"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { useRef, useState, type FormEvent } from "react";
import { ChevronDown } from "lucide-react";
import { buttonOutline, Notice } from "@/components/accounts/ui-parts";
import { StaffDepartureSelect } from "@/components/staff-ops/departure-select";
import { Pager, SelectField } from "@/components/staff-ops/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLoad } from "@/components/accounts/use-load";
import { request, AccountClientError } from "@/lib/customer-account-ui";
import { formatMoney, parseVnd } from "@/lib/admin-insights-ui";
import { formatVietnamTimestamp } from "@/lib/vietnam-time";
import { generateSupplyIdempotencyKey } from "@/lib/supply-ui";
import type { AssignmentDto } from "@/schemas/assignment";
import { createExpenseSchema, type DepartureExpenseDto, type DepartureExpensesDto } from "@/schemas/expense";
import type { DepartureOptionDto } from "@/schemas/departure";

const labels = { Staff: "Thù lao nhân sự", Fuel: "Nhiên liệu", Toll: "Phí cầu đường", Other: "Chi phí chuyến khác" } as const;
const manualExpenseTypes = ["Fuel", "Toll", "Other"] as const;
const endpoint = "/api/admin/departure-costs";
const ZERO = BigInt(0);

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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#263449]">Chi phí vận hành</h1>
          <p className="mt-1 text-sm text-[#3D4E66]">
            Ghi nhận nhiên liệu, cầu đường, chi phí phát sinh và đối chiếu nguồn chi phí theo từng chuyến.
          </p>
        </div>
        <Link href="/admin/statistics#staff-fees" className={buttonOutline}>
          Báo cáo thù lao theo kỳ
        </Link>
      </div>
      <section className="space-y-4 rounded-[8px] border border-[#D8E2EF] bg-white p-4 sm:p-5" aria-labelledby="expense-trip-title">
        <h2 id="expense-trip-title" className="text-base font-bold text-[#263449]">Chi phí theo chuyến</h2>
        <StaffDepartureSelect id="expense-departure" value={departure} onSelect={setDeparture} />
        {departure && <TripExpenses key={departure.departure_id} departure={departure}
          onUnauthorized={() => setRevoked(true)} />}
      </section>
    </div>
  );
}

function TripExpenses({ departure, onUnauthorized }: { departure: DepartureOptionDto; onUnauthorized: () => void }) {
  const departureId = departure.departure_id;
  const [page, setPage] = useState(1);
  const [type, setType] = useState<(typeof manualExpenseTypes)[number]>("Fuel");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [saved, setSaved] = useState(false);
  const attempt = useRef<{ form: string; key: string } | null>(null);

  const [exceptionOpen, setExceptionOpen] = useState(false);
  const [staffId, setStaffId] = useState("");
  const [staffBusy, setStaffBusy] = useState(false);
  const [staffFailure, setStaffFailure] = useState("");
  const [staffSaved, setStaffSaved] = useState(false);
  const staffAttempt = useRef<{ form: string; key: string } | null>(null);

  const load = useLoad<DepartureExpensesDto>(`${departureId}:${page}`, async signal => {
    try {
      return await request<DepartureExpensesDto>(`${endpoint}?departure_id=${departureId}&page=${page}`, signal);
    } catch (error) {
      if (!signal.aborted && error instanceof AccountClientError && error.status === 401) onUnauthorized();
      throw error;
    }
  });
  const assignments = useLoad<AssignmentDto>(`assignments:${departureId}`, async signal => {
    try {
      return await request<AssignmentDto>(`/api/staff/departures/${departureId}/assignments`, signal);
    } catch (error) {
      if (!signal.aborted && error instanceof AccountClientError && error.status === 401) onUnauthorized();
      throw error;
    }
  });

  const data = load.state.phase === "ready" ? load.state.data : null;
  const assignmentData = assignments.state.phase === "ready" ? assignments.state.data : null;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const body = { departure_id: departureId, cost_type: type, staff_id: null,
      amount: String(fields.get("amount") ?? "").trim(), description: String(fields.get("description") ?? "").trim() };
    const fingerprint = JSON.stringify(body);
    const key = attempt.current?.form === fingerprint ? attempt.current.key : generateSupplyIdempotencyKey();
    const parsed = createExpenseSchema.safeParse({ ...body, idempotency_key: key });
    setSaved(false);
    if (!parsed.success) { setFailure("Kiểm tra số tiền và nội dung khoản chi."); return; }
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

  async function saveStaffException(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (staffBusy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const body = { departure_id: departureId, cost_type: "Staff" as const, staff_id: Number(staffId),
      amount: String(fields.get("staff_amount") ?? "").trim(), description: String(fields.get("staff_description") ?? "").trim() };
    const fingerprint = JSON.stringify(body);
    const key = staffAttempt.current?.form === fingerprint ? staffAttempt.current.key : generateSupplyIdempotencyKey();
    const parsed = createExpenseSchema.safeParse({ ...body, idempotency_key: key });
    setStaffSaved(false);
    if (!parsed.success) { setStaffFailure("Kiểm tra nhân sự được chọn, số tiền và nội dung."); return; }
    staffAttempt.current = { form: fingerprint, key };
    setStaffFailure("");
    setStaffBusy(true);
    try {
      await request<DepartureExpenseDto>(endpoint, undefined, parsed.data, "POST");
      staffAttempt.current = null;
      form.reset();
      setStaffSaved(true);
      setPage(1);
      load.reload();
    } catch (error) {
      if (error instanceof AccountClientError && error.status === 401) onUnauthorized();
      else setStaffFailure(error instanceof Error ? error.message : "Chưa ghi được thù lao riêng.");
    } finally { setStaffBusy(false); }
  }

  const assignedStaffList = assignmentData
    ? assignmentData.vehicles.flatMap(vehicle =>
      vehicle.staff.map(member => ({ ...member, plateNumber: vehicle.plate_number })),
    )
    : [];
  const staffOptions = data?.staff.length
    ? data.staff.map(item => {
      const assigned = assignedStaffList.find(entry => entry.staff_id === item.staff_id);
      return {
        staff_id: item.staff_id,
        full_name: item.full_name,
        agreed_fee: assigned?.agreed_fee,
      };
    })
    : assignedStaffList.map(item => ({
      staff_id: item.staff_id,
      full_name: item.full_name,
      agreed_fee: item.agreed_fee,
    }));
  const selectedStaff = staffId ? staffOptions.find(item => String(item.staff_id) === staffId) ?? null : null;
  const hasFullCostPage = data ? data.pagination.totalPages <= 1 : false;
  const recordedForSelected = selectedStaff && hasFullCostPage && data
    ? data.items
      .filter(item => item.cost_type === "Staff" && item.staff?.staff_id === selectedStaff.staff_id)
      .reduce((sum, item) => sum + parseVnd(item.amount), ZERO)
    : null;
  const agreedForSelected = selectedStaff?.agreed_fee !== undefined && selectedStaff.agreed_fee !== null
    ? parseVnd(selectedStaff.agreed_fee)
    : null;
  const remainingForSelected = agreedForSelected !== null && recordedForSelected !== null
    ? (agreedForSelected > recordedForSelected ? agreedForSelected - recordedForSelected : ZERO)
    : null;
  const endedWithAgreedFee = Boolean(selectedStaff && agreedForSelected !== null && assignmentData?.status === "Ended");

  return (
    <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
      <div className="space-y-4">
        <form method="post" onSubmit={save} className="space-y-3 rounded-[8px] border border-[#D8E2EF] bg-[#F3F6FB]/55 p-3.5" aria-label="Ghi chi phí phát sinh">
          <h3 className="text-sm font-bold text-[#263449]">Ghi chi phí phát sinh</h3>
          <SelectField id="expense-type" label="Loại chi phí" value={type}
            onChange={value => { setType(value as typeof type); }} disabled={busy}
            options={manualExpenseTypes.map(value => ({ value, label: labels[value] }))} />
          <Input id="expense-amount" name="amount" label="Số tiền (₫)" inputMode="numeric" pattern="[1-9][0-9]{0,13}" maxLength={14} required disabled={busy} />
          <Input id="expense-description" name="description" label="Nội dung khoản chi" maxLength={300} required disabled={busy} />
          {failure && <p role="alert" className="text-sm text-[#C62828]">{failure}</p>}
          {saved && <p role="status" className="text-sm text-[#186734]">Đã ghi chi phí.</p>}
          <Button type="submit" variant="brand" disabled={!data} isLoading={busy}>Ghi chi phí</Button>
        </form>

        <div className="rounded-[8px] border border-[#D8E2EF] bg-white">
          <button
            type="button"
            aria-expanded={exceptionOpen}
            aria-controls="staff-fee-exception-panel"
            onClick={() => setExceptionOpen(open => !open)}
            className="flex w-full items-center justify-between gap-2 px-3.5 py-3 text-left text-sm font-bold text-[#263449] hover:bg-[#EEF4FC]"
          >
            <span>Ghi thù lao riêng</span>
            <ChevronDown aria-hidden="true" className={exceptionOpen ? "size-4 rotate-180 transition-transform" : "size-4 transition-transform"} />
          </button>
          {exceptionOpen && (
            <form
              id="staff-fee-exception-panel"
              method="post"
              onSubmit={saveStaffException}
              className="space-y-3 border-t border-[#D8E2EF] p-3.5"
              aria-label="Ghi thù lao riêng"
            >
              <p className="text-xs leading-5 text-[#3D4E66]">
                Dành cho Admin xử lý ngoại lệ, ứng trước theo mức đã chốt hoặc ghi cho phân công chưa chốt mức. Mức chuẩn chốt tại bước phân công và tự ghi phần còn thiếu khi Leader kết thúc chuyến.
              </p>
              <SelectField
                id="expense-staff"
                label="Nhân viên được phân công"
                value={staffId}
                onChange={value => { setStaffId(value); setStaffFailure(""); setStaffSaved(false); }}
                disabled={staffBusy || !staffOptions.length}
                options={[
                  { value: "", label: staffOptions.length ? "Chọn nhân viên" : "Chuyến chưa có nhân viên" },
                  ...staffOptions.map(item => ({
                    value: String(item.staff_id),
                    label: `${item.full_name} · #${item.staff_id}`,
                  })),
                ]}
              />
              {selectedStaff && (
                <dl className="space-y-1.5 rounded-[8px] border border-[#D8E2EF] bg-[#F3F6FB] p-3 text-xs text-[#263449]">
                  <div className="flex flex-wrap justify-between gap-2">
                    <dt className="text-[#3D4E66]">Nhân sự</dt>
                    <dd className="font-semibold">{selectedStaff.full_name} · #{selectedStaff.staff_id}</dd>
                  </div>
                  <div className="flex flex-wrap justify-between gap-2">
                    <dt className="text-[#3D4E66]">Chuyến</dt>
                    <dd className="font-semibold">#{departure.departure_id} · {departure.trip_name}</dd>
                  </div>
                  <div className="flex flex-wrap justify-between gap-2">
                    <dt className="text-[#3D4E66]">Mức đã chốt</dt>
                    <dd className="font-semibold tabular-nums">
                      {assignments.state.phase === "loading"
                        ? "Đang kiểm tra…"
                        : assignments.state.phase === "error"
                          ? "Không tải được thỏa thuận"
                          : agreedForSelected !== null
                            ? formatMoney(agreedForSelected)
                            : "Chưa chốt"}
                    </dd>
                  </div>
                  <div className="flex flex-wrap justify-between gap-2">
                    <dt className="text-[#3D4E66]">Đã ghi trên chuyến</dt>
                    <dd className="font-semibold tabular-nums">
                      {recordedForSelected !== null
                        ? formatMoney(recordedForSelected)
                        : "Xem nhiều trang ở bảng bên cạnh"}
                    </dd>
                  </div>
                  <div className="flex flex-wrap justify-between gap-2 border-t border-[#D8E2EF] pt-1.5">
                    <dt className="font-semibold text-[#1A4280]">Còn lại theo thỏa thuận</dt>
                    <dd className="font-bold tabular-nums text-[#1A4280]">
                      {agreedForSelected === null
                        ? assignments.state.phase === "ready" ? "Chưa chốt" : "—"
                        : remainingForSelected !== null
                          ? formatMoney(remainingForSelected)
                          : "Theo kiểm tra server"}
                    </dd>
                  </div>
                  {endedWithAgreedFee && (
                    <p className="pt-1 font-medium text-[#8A5A00]">
                      Chuyến đã kết thúc: phân công đã chốt mức không thể ghi thêm khoản thù lao mới.
                    </p>
                  )}
                </dl>
              )}
              <Input id="expense-staff-amount" name="staff_amount" label="Số tiền thù lao (₫)" inputMode="numeric" pattern="[1-9][0-9]{0,13}" maxLength={14} required disabled={staffBusy} />
              <Input id="expense-staff-description" name="staff_description" label="Lý do / nội dung ghi thù lao" maxLength={300} required disabled={staffBusy} />
              {staffFailure && <p role="alert" className="text-sm text-[#C62828]">{staffFailure}</p>}
              {staffSaved && <p role="status" className="text-sm text-[#186734]">Đã ghi thù lao riêng.</p>}
              <Button type="submit" variant="outline" disabled={!data || !staffId} isLoading={staffBusy}>
                Ghi thù lao riêng
              </Button>
            </form>
          )}
        </div>
      </div>
      <div className="min-w-0 space-y-4">
        {load.state.phase === "loading" && <p role="status" className="text-sm text-[#3D4E66]">Đang tải chi phí chuyến…</p>}
        {load.state.phase === "error" && <Notice tone="danger" title="Không tải được chi phí"
          action={<button type="button" className={buttonOutline} onClick={load.reload}>Thử lại</button>} />}
        {data && <>
          <div className="space-y-2">
            <dl className="grid grid-cols-2 gap-3 rounded-[8px] border border-[#D8E2EF] bg-[#F3F6FB]/75 p-3 text-sm sm:grid-cols-3">
              {([["Thù lao theo chuyến", data.breakdown.staff], ["Nhiên liệu và cầu đường", data.breakdown.vehicle],
                ["Chi khác", data.breakdown.other], ["Vật tư đã cấp trừ hoàn", data.breakdown.supplies],
                ["Tổng chi phí phân bổ", data.breakdown.allocated_total]] as const).map(([label, amount]) =>
                <div key={label}><dt className="text-xs text-[#3D4E66]">{label}</dt><dd className="mt-0.5 font-bold tabular-nums text-[#263449]">{amount === null ? "Thiếu giá nhập" : formatMoney(amount)}</dd></div>)}
            </dl>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
              <Link href="/staff" className="font-semibold text-[#2458A6] underline underline-offset-4 hover:text-[#1A4280]">
                Mở phân công nhân sự trên chuyến
              </Link>
              <Link href="/staff?tab=fleet" className="font-semibold text-[#2458A6] underline underline-offset-4 hover:text-[#1A4280]">
                Mở hồ sơ đội xe &amp; bảo dưỡng
              </Link>
              <Link href="/admin/statistics#staff-fees" className="font-semibold text-[#2458A6] underline underline-offset-4 hover:text-[#1A4280]">
                Xem tổng thù lao theo kỳ ở Thống kê
              </Link>
            </div>
          </div>
          {data.supplies.length > 0 && <section className="space-y-2 rounded-[8px] border border-[#D8E2EF] bg-white p-3.5 text-sm text-[#263449]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold">Vật tư xuất dùng theo chuyến</h3>
              <div className="flex flex-wrap gap-3 text-xs">
                <Link href="/staff/supplies" className="font-semibold text-[#2458A6] underline underline-offset-4 hover:text-[#1A4280]">
                  Mở kho vật tư
                </Link>
                <Link href="/staff/supplies/receipts" className="font-semibold text-[#2458A6] underline underline-offset-4 hover:text-[#1A4280]">
                  Mở phiếu nhập kho
                </Link>
              </div>
            </div>
            {data.supplies.map(row => <div key={row.item_id} className="border-b border-[#E8EEF8] pb-2 last:border-b-0 last:pb-0">
              <strong>{row.name}</strong> · <span className="tabular-nums font-semibold">{row.amount === null ? "Thiếu giá nhập" : formatMoney(row.amount)}</span>
              <p className="text-xs tabular-nums text-[#3D4E66]">Cấp {row.issued} · Hoàn {row.returned} · Còn lại {row.used} {row.unit}</p>
            </div>)}
            <p className="text-xs leading-5 text-[#3D4E66]">
              Vật tư đã tính vào chi mua khi duyệt phiếu nhập kho; giá trị xuất dùng dưới đây chỉ phục vụ phân tích chuyến, không cộng lần nữa vào tổng chi toàn doanh nghiệp.
            </p>
          </section>}
          {data.items.length ? <div role="region" aria-label="Danh sách khoản chi" tabIndex={0}
            className="overflow-x-auto rounded-[8px] border border-[#D8E2EF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2458A6]">
            <table className="w-full text-left text-sm sm:min-w-[480px]">
              <thead className="border-b border-[#163669] bg-[#1A4280] text-xs font-semibold text-white"><tr>
                <th scope="col" className="px-3 py-2.5">Loại chi</th>
                <th scope="col" className="hidden px-3 py-2.5 sm:table-cell">Nội dung</th>
                <th scope="col" className="hidden px-3 py-2.5 sm:table-cell">Ghi nhận lúc</th>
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
                    <span className="mt-1 block wrap-anywhere text-xs font-normal text-[#3D4E66] sm:hidden">{item.description}</span>
                    <span className="mt-1 block text-xs font-normal tabular-nums text-[#3D4E66] sm:hidden">{formatVietnamTimestamp(item.created_at)}</span>
                  </th>
                  <td className="hidden wrap-anywhere px-3 py-2.5 text-[#263449] sm:table-cell">{item.description}</td>
                  <td className="hidden whitespace-nowrap px-3 py-2.5 tabular-nums text-[#3D4E66] sm:table-cell">{formatVietnamTimestamp(item.created_at)}</td>
                  <td className="px-3 py-2.5 text-right font-medium tabular-nums whitespace-nowrap text-[#263449]">{formatMoney(item.amount)}</td>
                </tr>)}
              </tbody>
            </table>
          </div> : <p className="text-sm text-[#3D4E66]">Chưa có khoản chi cho chuyến này.</p>}
          <Pager label="Chi phí chuyến" {...data.pagination} onChange={setPage} disabled={busy} />
        </>}
      </div>
    </div>
  );
}
