"use client";

import { Pagination } from "@/components/ui/pagination";

import { openRecordFromRow, recordRowClass } from "@/components/ui/record-activation";

import { FilterBar, FilterSelect } from "@/components/ui/filter-actions";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { CalendarDays, CheckCircle2, Circle, Plus } from "lucide-react";
import type { Role } from "@/schemas/auth";
import type { TripSummaryDto } from "@/schemas/catalog";
import type { DepartureOptionDto, ManagedDepartureDto } from "@/schemas/departure";
import type { AssignmentDto } from "@/schemas/assignment";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DetailPaneShell, MasterDetailSplit, useMasterColumnWidths } from "@/components/ui/master-detail-split";
import { fetchStaffPickupsPage, fetchStaffTrips, formatVnd } from "@/lib/catalog-client";
import {
  buildPickupSchedule, departureApi, errorMessage, fromVietnamLocalInput, toVietnamLocalInput,
  type DepartureInput, type DepartureStatus,
} from "@/lib/staff-ops-client";
import { formatVietnamTimestamp } from "@/lib/vietnam-time";
import { VietnamTimeCell } from "@/components/ui/vietnam-time-cell";
import { cn } from "@/lib/utils";
import { fetchRouteManagerOptions } from "@/lib/customer-account-ui";
import { AssignmentPanel, summarizeCrew } from "./assignment-panel";
import { DepartureSeatMapPanel } from "./departure-seat-map-panel";
import {
  DepartureStatusPill, departureStatusLabel, departureStatusOptions, Drawer, EmptyState, Notice, Panel, RefreshButton, ResourceView,
  SectionHeader, SelectField, thClass, useResource, type NoticeValue,
} from "./shared";

const PAGE_SIZE = 10;
const closedStatuses: DepartureStatus[] = ["Ended", "Cancelled", "Rescheduled"];

async function fetchAllStaffTrips(): Promise<TripSummaryDto[]> {
  const first = await fetchStaffTrips({ page: 1, pageSize: 50, view: "options" });
  if (first.pagination.totalPages <= 1) return first.items;
  const rest = await Promise.all(
    Array.from({ length: first.pagination.totalPages - 1 }, (_, i) => fetchStaffTrips({ page: i + 2, pageSize: 50, view: "options" })),
  );
  return [first, ...rest].flatMap((page) => page.items);
}

// MVP state machine (PRD 4): no cancel or reschedule actions are offered anywhere.
// Running -> Ended belongs to the Leader flow (L02).
const transitions: Partial<Record<DepartureStatus, { to: DepartureStatus; label: string; confirm: string; hint: string }>> = {
  Draft: {
    to: "Open", label: "Mở bán", confirm: "Mở bán chuyến này? Lịch và điểm đón được khóa khi chuyến mở bán.",
    hint: "Điều kiện mở bán: có RouteMgr đang hoạt động phụ trách hóa đơn, ít nhất 1 điểm đón đang hoạt động, ít nhất 1 xe Sẵn sàng đã sinh đủ ghế và hạn đặt vé chưa qua.",
  },
  Open: {
    to: "Closed", label: "Đóng bán", confirm: "Đóng bán chuyến này? Khách sẽ không đặt thêm được.",
    hint: "Chỉ đóng bán khi đã qua hạn đặt vé hoặc mọi ghế đã bán hết.",
  },
  Closed: {
    to: "Confirmed", label: "Xác nhận chạy", confirm: "Xác nhận chuyến đủ điều kiện chạy? Sau khi xác nhận, không thể thêm xe vào chuyến.",
    hint: "Điều kiện chốt: đủ số khách tối thiểu (vé đã thanh toán), mỗi xe có tài xế và phụ xe, đủ Leader theo tỷ lệ Leader/khách.",
  },
  Confirmed: {
    to: "Running", label: "Bắt đầu chạy", confirm: "Bắt đầu vận hành chuyến này?",
    hint: "Chỉ bắt đầu được từ giờ đón sớm nhất (hoặc giờ khởi hành) và tổ lái phải còn đầy đủ, hợp lệ.",
  },
};

export function DepartureManager({ actorRole }: { actorRole: Role }) {
  const canManage = actorRole === "RouteMgr" || actorRole === "Admin";
  const canAssign = actorRole === "HRMgr" || actorRole === "Admin";
  return (
    <div className="space-y-6">
      {canManage && <TripDepartures actorRole={actorRole} canAssign={canAssign} />}
      {actorRole === "HRMgr" && <DepartureLookup />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// RouteMgr / Admin: all departures across trips with trip & status filters
// ---------------------------------------------------------------------------
function TripDepartures({ actorRole, canAssign }: { actorRole: Role; canAssign: boolean }) {
  const trips = useResource("staff-trips:all", fetchAllStaffTrips);
  const [tripId, setTripId] = useState<string>("");
  const [status, setStatus] = useState<"" | DepartureStatus>("");
  const [draft, setDraft] = useState({ tripId, status });
  const [page, setPage] = useState(1);
  const [form, setForm] = useState<{ mode: "create"; initialTripId: number } | { mode: "edit"; departure: ManagedDepartureDto } | null>(null);
  const [detailId, setDetailId] = useState<number | null>(null);
  const [notice, setNotice] = useState<NoticeValue>(null);

  const tripList = trips.data ?? [];
  const activeTrips = tripList.filter((trip) => trip.is_active);
  const selectedTripId = tripId ? Number(tripId) : undefined;
  const selectedTrip = selectedTripId ? tripList.find((trip) => trip.trip_id === selectedTripId) ?? null : null;
  const canCreateFromFilter = activeTrips.length > 0 && (selectedTrip === null || selectedTrip.is_active);
  const defaultCreateTripId = (selectedTrip?.is_active ? selectedTrip.trip_id : activeTrips[0]?.trip_id) ?? null;

  const departures = useResource(
    `departures:all:${selectedTripId ?? "all"}:${status}:${page}`,
    () => departureApi.listAll({ page, pageSize: PAGE_SIZE, trip_id: selectedTripId, status: status || undefined }),
  );

  return (
    <Panel className="space-y-5">
      <SectionHeader
        title="Vận hành chuyến khởi hành"
        description="Hiển thị toàn bộ chuyến khởi hành theo thời gian; có thể lọc nhanh theo tuyến và trạng thái."
        actions={<>
          <RefreshButton onClick={() => { trips.reload(); departures.reload(); }} loading={trips.loading || departures.loading} label="Làm mới danh sách chuyến" />
          <Button
            type="button"
            variant="brand"
            disabled={!canCreateFromFilter || defaultCreateTripId === null}
            onClick={() => defaultCreateTripId !== null && setForm({ mode: "create", initialTripId: defaultCreateTripId })}
            title={selectedTrip && !selectedTrip.is_active ? "Tuyến đang tạm ẩn, không tạo chuyến mới được" : undefined}
          >
            <Plus /> Tạo chuyến
          </Button>
        </>}
      />
      <Notice notice={notice} onClose={() => setNotice(null)} />

      {trips.error && (
        <Notice notice={{ type: "error", text: "Không tải được danh sách tuyến để lọc.", hint: trips.error }} onClose={() => trips.reload()} />
      )}

      <FilterBar label="Lọc chuyến khởi hành"
        onApply={() => { setTripId(draft.tripId); setStatus(draft.status); setPage(1); }}
        onReset={() => { setDraft({ tripId: "", status: "" }); setTripId(""); setStatus(""); setPage(1); }}>
        <FilterSelect
          id="departure-trip"
          label="Tuyến"
          value={draft.tripId}
          onChange={event => setDraft({ ...draft, tripId: event.target.value })}
          disabled={trips.loading && tripList.length === 0}
          options={[
            { value: "", label: "Tất cả tuyến" },
            ...tripList.map((trip) => ({
              value: String(trip.trip_id),
              label: `#${trip.trip_id} · ${trip.name}${trip.is_active ? "" : " (tạm ẩn)"}`,
            })),
          ]}
        />
        <FilterSelect
          id="departure-status-filter"
          label="Trạng thái"
          value={draft.status}
          onChange={event => setDraft({ ...draft, status: event.target.value as "" | DepartureStatus })}
          options={departureStatusOptions}
        />
      </FilterBar>

      <ResourceView
        resource={departures}
        loadingLabel="Đang tải danh sách chuyến..."
        errorTitle="Không thể tải danh sách chuyến"
        isEmpty={(data) => data.items.length === 0 && data.pagination.page === 1}
        empty={(
          <EmptyState
            icon={<CalendarDays className="size-10 text-[#3D4E66]/60" aria-hidden />}
            title={status || selectedTripId ? "Không có chuyến khớp bộ lọc" : "Chưa có chuyến nào"}
            message={status || selectedTripId ? "Thử đổi tuyến hoặc trạng thái khác." : "Tạo chuyến nháp đầu tiên để mở bán và phân công."}
            action={canCreateFromFilter && defaultCreateTripId !== null && (
              <Button type="button" variant="brand" size="sm" onClick={() => setForm({ mode: "create", initialTripId: defaultCreateTripId })}>
                <Plus /> Tạo chuyến
              </Button>
            )}
          />
        )}
      >
        {(data) => (
          <>
            <p role="status" className="text-xs font-medium text-[#3D4E66]">
              Tổng <strong className="tabular-nums text-[#263449]">{data.pagination.totalItems}</strong> chuyến khởi hành
              {selectedTrip ? ` · Tuyến: ${selectedTrip.name}` : ""}
            </p>
            <div className="overflow-hidden rounded-[8px] border border-[#D8E2EF] bg-white">
              <div role="region" aria-label="Bảng danh sách chuyến khởi hành" tabIndex={0} className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2458A6]">
                <table className="w-full min-w-[780px] border-separate border-spacing-0 text-left text-sm [&_tbody_tr:not(:last-child)>*]:border-b [&_tbody_tr>*]:border-[#E8EEF8]">
                  <caption className="sr-only">Danh sách chuyến khởi hành toàn hệ thống</caption>
                  <thead>
                    <tr className="border-b border-[#163669] bg-[#1A4280] text-xs font-semibold text-white">
                      <th scope="col" className={cn(thClass, "sticky left-0 z-20 border-r border-[#2E5CA5]")}>Chuyến &amp; tuyến</th>
                      <th scope="col" className={thClass}>Khởi hành lúc</th>
                      <th scope="col" className={cn(thClass, "hidden lg:table-cell")}>Hạn đặt vé</th>
                      <th scope="col" className={thClass}>Trạng thái</th>
                      <th scope="col" className={cn(thClass, "text-right")}>Giá &amp; quy mô</th>
                      <th scope="col" className={thClass}>Phụ trách hóa đơn</th>
                      <th scope="col" className={cn(thClass, "text-right")}>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((departure) => (
                      <tr
                        key={departure.departure_id}
                        className={cn("bg-white even:bg-[#F7FAFE] hover:bg-[#EEF4FC]", recordRowClass)}
                        onClick={openRecordFromRow}
                      >
                        <th scope="row" className="sticky left-0 z-10 max-w-[16rem] border-r border-[#E8EEF8] bg-inherit px-3 py-2.5 text-left align-top font-normal">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              data-record
                              aria-current={detailId === departure.departure_id ? "true" : undefined}
                              onClick={() => setDetailId(departure.departure_id)}
                              className="font-mono font-bold text-[#2458A6] underline-offset-4 hover:text-[#1A4280] hover:underline"
                            >
                              #{departure.departure_id}
                            </button>
                            {departure.is_demo && (
                              <span className="rounded-[5px] bg-[#E8EEF8] px-1.5 py-0.5 text-xs font-semibold text-[#3D4E66]">DEMO</span>
                            )}
                          </div>
                          <p className="mt-0.5 font-semibold text-[#263449]">{departure.trip_name}</p>
                        </th>
                        <td className="px-3 py-2.5 align-top">
                          <VietnamTimeCell iso={departure.departure_date} emphasize />
                        </td>
                        <td className="hidden px-3 py-2.5 align-top lg:table-cell">
                          <VietnamTimeCell iso={departure.booking_deadline} />
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          <DepartureStatusPill status={departure.status} />
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right align-top">
                          <p className="font-semibold tabular-nums text-[#263449]">{formatVnd(departure.price)}</p>
                          <p className="mt-0.5 text-xs tabular-nums text-[#3D4E66]">
                            Tối thiểu {departure.min_passengers} · {departure.pickups.length} điểm đón
                          </p>
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          <span className={cn("text-xs font-semibold", departure.invoice_owner ? "text-[#263449]" : "text-[#C62828]")}>
                            {departure.invoice_owner ? departure.invoice_owner.full_name : "Chưa phân công"}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right align-top">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            {canEditDeparture(departure, actorRole) && (
                              <Button type="button" variant="outline" size="sm" onClick={() => setForm({ mode: "edit", departure })}>
                                {departure.status === "Draft" ? "Sửa nháp" : "Đổi phụ trách"}
                              </Button>
                            )}
                            <Button type="button" variant="outline" size="sm" onClick={() => setDetailId(departure.departure_id)}>
                              Chi tiết
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <Pagination label="Phân trang chuyến" noun="chuyến" {...data.pagination}
              onChange={setPage} disabled={departures.loading} />
          </>
        )}
      </ResourceView>

      {form && (
        <DepartureFormDrawer
          key={form.mode === "edit" ? form.departure.departure_id : `create:${form.initialTripId}`}
          initialTripId={form.mode === "edit" ? form.departure.trip_id : form.initialTripId}
          activeTrips={activeTrips}
          actorRole={actorRole}
          departure={form.mode === "edit" ? form.departure : null}
          onClose={() => setForm(null)}
          onSaved={(departure, created) => {
            setForm(null);
            setNotice({ type: "success", text: created ? `Đã tạo chuyến nháp #${departure.departure_id}.` : `Đã cập nhật chuyến #${departure.departure_id}.` });
            if (created) {
              setStatus("Draft");
              setDraft({ tripId, status: "Draft" });
              setPage(1);
              setDetailId(departure.departure_id);
            }
            departures.reload();
          }}
        />
      )}
      <DepartureDetailDrawer departureId={detailId} actorRole={actorRole} canAssign={canAssign} onClose={() => setDetailId(null)}
        onChanged={departures.reload} onEdit={(departure) => { setDetailId(null); setForm({ mode: "edit", departure }); }} />
    </Panel>
  );
}

function canEditDeparture(departure: ManagedDepartureDto, actorRole: Role) {
  if (departure.status === "Draft") return true;
  return actorRole === "Admin" && !closedStatuses.includes(departure.status);
}

// ---------------------------------------------------------------------------
// Detail: readiness checklist, status transition and assignments
// ---------------------------------------------------------------------------
function DepartureDetailDrawer({ departureId, actorRole, canAssign, onClose, onChanged, onEdit }: {
  departureId: number | null; actorRole: Role; canAssign: boolean; onClose: () => void; onChanged: () => void;
  onEdit: (departure: ManagedDepartureDto) => void;
}) {
  const departure = useResource(departureId === null ? null : `departure:${departureId}`, () => departureApi.read(departureId!));
  const [crew, setCrew] = useState<AssignmentDto | null>(null);
  const [notice, setNotice] = useState<NoticeValue>(null);
  const [busy, setBusy] = useState(false);

  async function transition(current: ManagedDepartureDto) {
    const next = transitions[current.status];
    if (!next || !window.confirm(next.confirm)) return;
    setBusy(true);
    setNotice(null);
    try {
      const updated = await departureApi.setStatus(current.departure_id, next.to);
      departure.setData(updated);
      setNotice({ type: "success", text: `Chuyến #${updated.departure_id} đã chuyển sang “${departureStatusLabel[updated.status].label}”.` });
      onChanged();
    } catch (err) {
      setNotice({ type: "error", text: errorMessage(err), hint: next.hint });
    } finally {
      setBusy(false);
    }
  }

  const close = () => { setNotice(null); setCrew(null); onClose(); };

  return (
    <Drawer open={departureId !== null} onClose={close} title={`Chuyến #${departureId ?? ""}`}>
      <Notice notice={notice} onClose={() => setNotice(null)} />
      <ResourceView resource={departure} loadingLabel="Đang tải chuyến..." errorTitle="Không thể tải chuyến" isEmpty={() => false} empty={null}>
        {(data) => {
          const next = transitions[data.status];
          const summary = crew && crew.departure_id === data.departure_id ? summarizeCrew(crew) : null;
          const seatMapSyncKey = crew && crew.departure_id === data.departure_id
            ? (crew.vehicles.map((vehicle) => `${vehicle.dep_vehicle_id}:${vehicle.generated_seats}`).join(",") || "empty")
            : null;
          return (
            <div className="space-y-6">
              <div className="space-y-2 text-xs text-[#263449]">
                <p className="text-sm font-bold text-[#1A4280]">{data.trip_name}</p>
                <div className="flex flex-wrap items-center gap-2"><DepartureStatusPill status={data.status} />
                  <span className="font-bold tabular-nums text-[#263449]">{formatVnd(data.price)}</span></div>
                <p>Khởi hành lúc <b className="tabular-nums">{formatVietnamTimestamp(data.departure_date)}</b> · hạn đặt vé <b className="tabular-nums">{formatVietnamTimestamp(data.booking_deadline)}</b></p>
                <p>Nhân viên phụ trách hóa đơn: <b className={cn(!data.invoice_owner && "text-[#C62828]")}>{data.invoice_owner?.full_name ?? "Chưa phân công"}</b></p>
                {data.pickups.length > 0 && (
                  <ul className="space-y-1 rounded-[8px] border border-[#D8E2EF] bg-[#F3F6FB]/75 p-3">
                    {data.pickups.map((pickup) => (
                      <li key={pickup.dep_pickup_id}><b className="tabular-nums">{formatVietnamTimestamp(pickup.pickup_time)}</b> — {pickup.name}, {pickup.address}</li>
                    ))}
                  </ul>
                )}
              </div>

              {data.status === "Draft" && (
                <Checklist items={[
                  { ok: !!data.invoice_owner, label: "Có RouteMgr phụ trách hóa đơn" },
                  { ok: data.pickups.length > 0, label: "Có ít nhất 1 điểm đón trong lịch" },
                  { ok: new Date(data.booking_deadline) > new Date(), label: "Hạn đặt vé chưa qua" },
                  { ok: summary ? summary.vehicles > 0 && summary.seats > 0 : null, label: "Đã gán xe và sinh ghế" },
                ]} />
              )}
              {data.status === "Closed" && summary && (
                <Checklist items={[
                  { ok: summary.missingDriver === 0, label: "Mỗi xe có tài xế" },
                  { ok: summary.missingAssistant === 0, label: "Mỗi xe có phụ xe" },
                  { ok: summary.leaders > 0, label: "Có Leader (đủ theo tỷ lệ khách sẽ được server kiểm tra)" },
                ]} />
              )}

              {(actorRole === "RouteMgr" || actorRole === "Admin") && (
                <div className="flex flex-wrap gap-2">
                  {next ? (
                    <Button type="button" variant="brand" isLoading={busy} onClick={() => transition(data)}>{next.label}</Button>
                  ) : (
                    <p className="text-xs text-[#3D4E66]">
                      {data.status === "Running" ? "Leader kết thúc chuyến từ cổng Leader." : "Không còn thao tác trạng thái cho chuyến này."}
                    </p>
                  )}
                  {canEditDeparture(data, actorRole) && (
                    <Button type="button" variant="outline" onClick={() => onEdit(data)}>
                      {data.status === "Draft" ? "Sửa nháp" : data.status === "Open" ? "Sửa giá và người phụ trách" : "Đổi người phụ trách"}
                    </Button>
                  )}
                </div>
              )}

              {/* Remount on status change: editable actions depend on the departure status. */}
              <DepartureSeatMapPanel departureId={data.departure_id} refreshKey={seatMapSyncKey} />
              {data.status === "Draft" && !canAssign && <p className="rounded-[8px] border border-[#D8E2EF] bg-[#F3F6FB]/75 p-3 text-sm text-[#3D4E66]">
                Nhờ quản lý nhân sự gán xe cho chuyến này trước khi mở bán. Họ có thể chọn chuyến trong mục Vận hành.
              </p>}
              <AssignmentPanel key={`${data.departure_id}:${data.status}`} departureId={data.departure_id} canEdit={canAssign} onChanged={setCrew} />
            </div>
          );
        }}
      </ResourceView>
    </Drawer>
  );
}

function Checklist({ items }: { items: { ok: boolean | null; label: string }[] }) {
  return (
    <ul className="space-y-1.5 rounded-[8px] border border-[#D8E2EF] bg-[#F3F6FB]/50 p-3 text-xs text-[#263449]">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-2">
          {item.ok ? <CheckCircle2 className="size-4 text-[#186734]" aria-hidden /> : <Circle className={cn("size-4", item.ok === false ? "text-[#C62828]" : "text-[#B8C7DC]")} aria-hidden />}
          <span className={cn(item.ok === false && "text-[#C62828]")}>{item.label}</span>
          <span className="sr-only">{item.ok ? "đạt" : item.ok === false ? "chưa đạt" : "đang kiểm tra"}</span>
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Draft schedule editing and Admin changes that apply to newly issued invoices.
// ---------------------------------------------------------------------------
function DepartureFormDrawer({ initialTripId, activeTrips, actorRole, departure, onClose, onSaved }: {
  initialTripId: number; activeTrips: TripSummaryDto[]; actorRole: Role; departure: ManagedDepartureDto | null; onClose: () => void;
  onSaved: (departure: ManagedDepartureDto, created: boolean) => void;
}) {
  const scheduleLocked = departure !== null && departure.status !== "Draft";
  const canEditOpenPrice = actorRole === "Admin" && departure?.status === "Open";
  const ownerRequired = !departure || (scheduleLocked && !canEditOpenPrice);
  const [selectedTripId, setSelectedTripId] = useState(initialTripId);
  const tripId = departure ? departure.trip_id : selectedTripId;
  const [pickupPage, setPickupPage] = useState(1);
  const pickups = useResource(scheduleLocked ? null : `form-pickups:${tripId}:${pickupPage}`,
    () => fetchStaffPickupsPage(tripId, { page: pickupPage, pageSize: PAGE_SIZE, view: "options" }));
  const [departureDate, setDepartureDate] = useState(departure ? toVietnamLocalInput(departure.departure_date) : "");
  const [deadline, setDeadline] = useState(departure ? toVietnamLocalInput(departure.booking_deadline) : "");
  const [minPassengers, setMinPassengers] = useState(String(departure?.min_passengers ?? 10));
  const [priceOverride, setPriceOverride] = useState(departure?.price_override ?? "");
  const [owner, setOwner] = useState(departure?.invoice_owner ? String(departure.invoice_owner.user_id) : "");
  const [schedule, setSchedule] = useState<Record<number, string>>(() =>
    Object.fromEntries((departure?.pickups ?? []).map((item) => [item.pickup_id, toVietnamLocalInput(item.pickup_time)])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isAdmin = actorRole === "Admin";
  const managers = useResource(isAdmin ? "active-invoice-owners" : null, () => fetchRouteManagerOptions({ activeOnly: true }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const price = priceOverride.trim() || null;
      if (scheduleLocked) {
        const actorChangedOwner = Boolean(owner) && Number(owner) !== departure.invoice_owner?.user_id;
        const changedPrice = canEditOpenPrice && price !== departure.price_override;
        if (!actorChangedOwner && !changedPrice) { onClose(); return; }
        onSaved(await departureApi.update(departure.departure_id, {
          ...(actorChangedOwner ? { invoice_owner_user_id: Number(owner) } : {}),
          ...(changedPrice ? { price_override: price } : {}),
        }), false);
        return;
      }
      const input: DepartureInput = {
        departure_date: fromVietnamLocalInput(departureDate),
        booking_deadline: fromVietnamLocalInput(deadline),
        min_passengers: Number(minPassengers),
        ...(price !== (departure?.price_override ?? null) ? { price_override: price } : {}),
        pickups: buildPickupSchedule(schedule),
        ...(isAdmin && owner ? { invoice_owner_user_id: Number(owner) } : {}),
      };
      if (Date.parse(input.booking_deadline) <= Date.now() || Date.parse(input.booking_deadline) > Date.parse(input.departure_date)) {
        setError("Hạn đặt vé phải sau thời điểm hiện tại và trước hoặc bằng giờ khởi hành.");
        return;
      }
      const pickupTimes = input.pickups.map(pickup => Date.parse(pickup.pickup_time));
      if (pickupTimes.some(time => time < Date.parse(input.booking_deadline) || Math.abs(time - Date.parse(input.departure_date)) > 86_400_000)) {
        setError("Kiểm tra giờ đón. Giờ này phải từ hạn đặt vé trở đi và cách giờ khởi hành tối đa 24 giờ.");
        return;
      }
      onSaved(departure ? await departureApi.update(departure.departure_id, input) : await departureApi.create(tripId, input), !departure);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const title = scheduleLocked ? `Sửa chuyến #${departure.departure_id}` : departure ? `Sửa chuyến nháp #${departure.departure_id}` : "Tạo chuyến nháp";
  const activePickups = (pickups.data?.items ?? []).filter((item) => item.is_active || item.pickup_id in schedule);

  return (
    <Drawer open onClose={onClose} title={title} busy={busy}
      description={scheduleLocked ? "Thay đổi chỉ áp dụng cho hóa đơn lập sau khi lưu." : "Giờ nhập theo giờ Việt Nam (UTC+7)."}>
      <form onSubmit={submit} className="space-y-4">
        <Notice notice={error ? { type: "error", text: error, hint: scheduleLocked
          ? "Người phụ trách phải là tài khoản RouteMgr đang hoạt động."
          : "Hạn đặt vé phải ở tương lai và không sau giờ khởi hành; giờ đón phải sau hạn đặt vé và cách giờ khởi hành không quá 24 giờ. Đổi ngày khởi hành cần bỏ xe đã gán trước." } : null}
          onClose={() => setError(null)} />

        {!departure && activeTrips.length > 0 && (
          <SelectField
            id="dep-form-trip"
            label="Tuyến"
            value={String(selectedTripId)}
            disabled={busy}
            onChange={(value) => {
              setSelectedTripId(Number(value));
              setPickupPage(1);
              setSchedule({});
            }}
            options={activeTrips.map((trip) => ({ value: String(trip.trip_id), label: `#${trip.trip_id} · ${trip.name}` }))}
          />
        )}

        {canEditOpenPrice && (
          <Input id="dep-price" label="Giá riêng của chuyến (VNĐ)" inputMode="numeric" pattern="0|[1-9][0-9]{0,13}"
            value={priceOverride} onChange={event => setPriceOverride(event.target.value)} helperText="Để trống để dùng giá gốc của tuyến." />
        )}
        {!scheduleLocked && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input id="dep-date" label="Giờ khởi hành" type="datetime-local" required value={departureDate} onChange={(event) => setDepartureDate(event.target.value)} />
              <Input id="dep-deadline" label="Hạn đặt vé" type="datetime-local" required value={deadline} max={departureDate || undefined}
                onChange={(event) => setDeadline(event.target.value)} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input id="dep-min" label="Số khách tối thiểu" type="number" min={1} max={200} required value={minPassengers} onChange={(event) => setMinPassengers(event.target.value)} />
              <Input id="dep-price" label="Giá riêng (VND)" inputMode="numeric" pattern="0|[1-9][0-9]{0,13}" value={priceOverride}
                onChange={(event) => setPriceOverride(event.target.value)} helperText="Để trống để dùng giá cơ sở của tuyến." />
            </div>
            <fieldset className="space-y-2 rounded-[8px] border border-[#D8E2EF] p-3">
              <legend className="px-1 text-xs font-bold text-[#263449]">Lịch điểm đón</legend>
              <ResourceView resource={pickups} loadingLabel="Đang tải điểm đón..." errorTitle="Không thể tải điểm đón"
                isEmpty={() => activePickups.length === 0}
                empty={<EmptyState title="Trang này không có điểm đón hoạt động"
                  message={pickups.data && pickups.data.pagination.totalPages > 1
                    ? "Thử chọn trang khác để xem thêm điểm đón."
                    : "Thêm điểm đón ở tab Tuyến & điểm đón. Chuyến cần ít nhất 1 điểm đón để mở bán."} />}>
                {() => (
                  <ul className="space-y-3">
                    {activePickups.map((pickup) => {
                      const checked = pickup.pickup_id in schedule;
                      return (
                        <li key={pickup.pickup_id} className="space-y-2">
                          <label className="flex items-start gap-2 text-xs text-[#263449]">
                            <input type="checkbox" className="mt-0.5 size-4 accent-[#2458A6]" checked={checked}
                              onChange={(event) => setSchedule((current) => {
                                const copy = { ...current };
                                if (event.target.checked) copy[pickup.pickup_id] = departureDate; else delete copy[pickup.pickup_id];
                                return copy;
                              })} />
                            <span><b>{pickup.name}</b> — {pickup.address}</span>
                          </label>
                          {checked && (
                            <Input id={`pickup-time-${pickup.pickup_id}`} aria-label={`Giờ đón tại ${pickup.name}`} type="datetime-local" required
                              value={schedule[pickup.pickup_id]} onChange={(event) => setSchedule((current) => ({ ...current, [pickup.pickup_id]: event.target.value }))} />
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </ResourceView>
              {pickups.data && <Pagination label="Phân trang điểm đón" noun="điểm đón" {...pickups.data.pagination}
                onChange={setPickupPage} disabled={pickups.loading} />}
              {pickups.error && <Pagination label="Phân trang điểm đón" page={pickupPage} hasMore={false} onChange={setPickupPage} />}
            </fieldset>
          </>
        )}

        <fieldset className="space-y-2 rounded-[8px] border border-[#D8E2EF] p-3">
          <legend className="px-1 text-xs font-bold text-[#263449]">Nhân viên phụ trách hóa đơn</legend>
          {isAdmin ? (
            <>
              <SelectField id="dep-owner" label="Người phụ trách" required={ownerRequired} value={owner} onChange={setOwner}
                disabled={managers.loading || !!managers.error || busy}
                options={[{ value: "", label: managers.loading ? "Đang tải nhân viên…" : "Chọn quản lý tuyến" },
                  ...((departure?.invoice_owner && !managers.data?.some(item => item.user_id === departure.invoice_owner?.user_id)) ?
                    [{ value: String(departure.invoice_owner.user_id), label: `${departure.invoice_owner.full_name} (hiện tại)` }] : []),
                  ...(managers.data ?? []).map(item => ({ value: String(item.user_id), label: item.full_name }))]} />
              {managers.error && <Button type="button" variant="outline" onClick={managers.reload}>Tải lại danh sách nhân viên</Button>}
              {!managers.loading && managers.data?.length === 0 && <p className="text-sm text-[#3D4E66]">Cần một tài khoản quản lý tuyến đang hoạt động để phụ trách chuyến.</p>}
            </>
          ) : (
            <p className="text-xs text-[#3D4E66]">
              {departure?.invoice_owner ? `${departure.invoice_owner.full_name} — ` : ""}Chuyến do bạn tạo sẽ do chính bạn phụ trách hóa đơn. Chỉ Admin đổi được người phụ trách.
            </p>
          )}
        </fieldset>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Hủy</Button>
          <Button type="submit" variant="brand" isLoading={busy} disabled={isAdmin && ownerRequired && !owner}>
            {departure ? "Lưu thay đổi" : "Tạo chuyến nháp"}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}

// ---------------------------------------------------------------------------
// HRMgr selects a departure from the all-departures table, then manages its crew.
// ---------------------------------------------------------------------------
function DepartureLookup() {
  const [status, setStatus] = useState<"" | DepartureStatus>("");
  const [draftStatus, setDraftStatus] = useState(status);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<DepartureOptionDto | null>(null);
  const [crew, setCrew] = useState<AssignmentDto | null>(null);
  const departureColumns = useMasterColumnWidths({ departure: 105, start: 155 });
  const detailTriggerRef = useRef<HTMLElement | null>(null);
  const savedScrollYRef = useRef<number | null>(null);
  const detailHeadingId = useId();
  const detailHeadingRef = useRef<HTMLHeadingElement>(null);
  const departures = useResource(
    `departure-options-table:${status}:${page}`,
    () => departureApi.options({ page, pageSize: PAGE_SIZE, status: status || undefined }),
  );

  function openDeparture(item: DepartureOptionDto) {
    if (selected?.departure_id === item.departure_id) return;
    if (selected === null) savedScrollYRef.current = window.scrollY;
    detailTriggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setCrew(null);
    setSelected(item);
  }

  function closeDeparture(restoreFocus = true) {
    const trigger = detailTriggerRef.current;
    const scrollY = savedScrollYRef.current;
    detailTriggerRef.current = null;
    savedScrollYRef.current = null;
    setCrew(null);
    setSelected(null);
    if (restoreFocus) {
      requestAnimationFrame(() => {
        if (scrollY !== null) window.scrollTo(0, scrollY);
        trigger?.focus({ preventScroll: true });
      });
    }
  }

  useEffect(() => {
    if (selected) {
      detailHeadingRef.current?.focus({ preventScroll: window.matchMedia("(min-width: 80rem)").matches });
    }
  }, [selected]);

  const seatMapSyncKey = selected && crew && crew.departure_id === selected.departure_id
    ? (crew.vehicles.map((vehicle) => `${vehicle.dep_vehicle_id}:${vehicle.generated_seats}`).join(",") || "empty")
    : null;

  const detailPane = selected ? (
    <DetailPaneShell
      headingId={detailHeadingId}
      headingRef={detailHeadingRef}
      title={`Phân công chuyến #${selected.departure_id}`}
      subtitle={`${selected.trip_name} · Khởi hành lúc ${formatVietnamTimestamp(selected.departure_date)}`}
      statusBadge={<DepartureStatusPill status={selected.status} />}
      onClose={() => closeDeparture()}
    >
      <AssignmentPanel key={selected.departure_id} departureId={selected.departure_id} canEdit onChanged={setCrew} />
      <DepartureSeatMapPanel departureId={selected.departure_id} refreshKey={seatMapSyncKey} />
    </DetailPaneShell>
  ) : null;

  return (
    <MasterDetailSplit detail={detailPane} onClose={() => closeDeparture()} toolbar={<>
        <SectionHeader
          title="Danh sách chuyến cần phân công"
          description="Chọn một chuyến từ bảng bên dưới để gán xe, tài xế, phụ xe và Leader."
          actions={<RefreshButton onClick={departures.reload} loading={departures.loading} label="Làm mới danh sách chuyến" />}
        />
        <FilterBar label="Lọc chuyến cần phân công"
          onApply={() => { setStatus(draftStatus); setPage(1); closeDeparture(false); }}
          onReset={() => { setDraftStatus(""); setStatus(""); setPage(1); closeDeparture(false); }}>
          <FilterSelect
            id="lookup-departure-status"
            label="Trạng thái"
            value={draftStatus}
            onChange={event => setDraftStatus(event.target.value as "" | DepartureStatus)}
            options={departureStatusOptions}
          />
        </FilterBar>
      </>}>
      <Panel className="space-y-4">
        <ResourceView
          resource={departures}
          loadingLabel="Đang tải danh sách chuyến..."
          errorTitle="Không thể tải danh sách chuyến"
          isEmpty={(data) => data.items.length === 0}
          empty={<EmptyState title="Không có chuyến phù hợp" message="Thử đổi trạng thái lọc." />}
        >
          {(data) => (
            <>
              <div className="overflow-hidden rounded-[8px] border border-[#D8E2EF] bg-white">
                <div className="overflow-x-auto">
                  <table className="w-full table-fixed text-left text-sm"
                    style={selected ? undefined : { minWidth: 630 + departureColumns.addedWidth }}>
                    <colgroup>
                      <col style={selected ? undefined : { width: departureColumns.widths.departure }} />
                      {!selected && <col />}
                      <col className={selected ? "w-24" : undefined} style={selected ? undefined : { width: departureColumns.widths.start }} />
                      <col className={selected ? "w-24" : "w-32"} />
                      <col className="w-28" />
                    </colgroup>
                    <thead className="border-b border-[#163669] bg-[#1A4280] text-xs font-semibold text-white">
                      <tr>
                        <th scope="col" className="relative px-2.5 py-2.5 pr-4">{selected ? "Chuyến & tuyến" : "Mã chuyến"}
                          {!selected && departureColumns.handle("departure", "Mã chuyến")}
                        </th>
                        {!selected && <th scope="col" className="px-2.5 py-2.5">Tuyến</th>}
                        <th scope="col" className="relative px-2.5 py-2.5 pr-4">Khởi hành lúc
                          {!selected && departureColumns.handle("start", "Khởi hành lúc")}
                        </th>
                        <th scope="col" className="px-2.5 py-2.5">Trạng thái</th>
                        <th scope="col" className="px-2.5 py-2.5 text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E8EEF8]">
                      {data.items.map((item) => {
                        const isSelected = selected?.departure_id === item.departure_id;
                        return (
                          <tr
                            key={item.departure_id}
                            className={cn(recordRowClass, isSelected ? "bg-[#E8EEF8]" : "bg-white even:bg-[#F7FAFE] hover:bg-[#EEF4FC]")}
                            onClick={openRecordFromRow}
                          >
                            <th scope="row" className="wrap-anywhere px-2.5 py-2.5 text-left font-semibold text-[#263449]">
                              <span className="font-mono text-xs text-[#2458A6]">#{item.departure_id}</span>
                              {selected && ` · ${item.trip_name}`}
                            </th>
                            {!selected && <td className="wrap-anywhere px-2.5 py-2.5 font-semibold">{item.trip_name}</td>}
                            <td className="px-2.5 py-2.5">
                              <VietnamTimeCell iso={item.departure_date} emphasize className={selected ? undefined : "flex-nowrap"} />
                            </td>
                            <td className="px-2.5 py-2.5">
                              <DepartureStatusPill status={item.status} />
                            </td>
                            <td className="px-2.5 py-2.5 text-right">
                              <Button
                                type="button"
                                variant={isSelected ? "brand" : "outline"}
                                size="sm"
                                data-record
                                aria-pressed={isSelected}
                                onClick={() => openDeparture(item)}
                              >
                                {isSelected ? "Đang chọn" : "Phân công"}
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
              <Pagination label="Phân trang chuyến" noun="chuyến" {...data.pagination}
                onChange={nextPage => { closeDeparture(false); setPage(nextPage); }} disabled={departures.loading} />
            </>
          )}
        </ResourceView>
      </Panel>
    </MasterDetailSplit>
  );
}
