"use client";

import { Dialog } from "@base-ui/react/dialog";
import { Plus, TicketPercent, X } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { formatVnd, formatVietnamDateTime } from "@/lib/catalog-client";
import { fromVietnamLocalInput, toVietnamLocalInput } from "@/lib/staff-ops-client";
import type { VoucherDto, VoucherWrite } from "@/schemas/fare";

type VoucherTrip = { trip_id: number; name: string };

type Coupon = {
  id: number;
  code: string;
  kind: "percent" | "fixed";
  value: number;
  starts: string;
  ends: string;
  minimum: number;
  limit: number;
  used: number;
  tripIds: number[];
  held: number;
  paused: boolean;
};

const emptyDraft: Coupon = { id: 0, code: "", kind: "percent", value: 10, starts: "", ends: "", minimum: 0, limit: 50, used: 0, held: 0, tripIds: [], paused: false };

function fromDto(row: VoucherDto): Coupon {
  return { id: row.voucher_id, code: row.code, kind: row.kind, value: Number(row.value), minimum: Number(row.minimum),
    starts: row.starts_at ? toVietnamLocalInput(row.starts_at) : "", ends: row.ends_at ? toVietnamLocalInput(row.ends_at) : "",
    limit: row.usage_limit, used: row.paid_count, held: row.held_count, tripIds: row.trip_ids, paused: row.paused };
}

async function persistVoucher(row: Coupon, pauseOnly = false): Promise<Coupon> {
  const payload: VoucherWrite | Pick<VoucherWrite, "paused"> = pauseOnly ? { paused: row.paused } :
    { code: row.code, kind: row.kind, value: String(row.value), minimum: String(row.minimum),
    starts_at: row.starts ? fromVietnamLocalInput(row.starts) : null,
    ends_at: row.ends ? fromVietnamLocalInput(row.ends) : null, usage_limit: row.limit, trip_ids: row.tripIds, paused: row.paused };
  const response = await fetch(row.id ? `/api/admin/vouchers/${row.id}` : "/api/admin/vouchers", {
    method: row.id ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
  });
  const body = await response.json();
  if (!response.ok || !body.data) throw new Error(body?.error?.message ?? "Không thể lưu phiếu giảm giá.");
  return fromDto(body.data);
}
const sampleSubtotal = 600000;
const control = "min-h-11 w-full min-w-0 rounded-[5px] border border-neutral-400 bg-white px-3 text-base focus-visible:outline-2 focus-visible:outline-forest-dark";
const secondary = "inline-flex min-h-11 items-center justify-center gap-2 rounded-[5px] border border-neutral-300 px-3 text-sm font-semibold hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-forest-dark";
const primary = "inline-flex min-h-11 items-center justify-center gap-2 rounded-[5px] bg-brand-yellow px-4 text-sm font-bold text-black hover:bg-brand-yellow-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest-dark";
const statuses = {
  active: { label: "Đang áp dụng", tone: "bg-green-50 text-forest-dark" },
  upcoming: { label: "Chưa bắt đầu", tone: "bg-amber-50 text-amber-900" },
  expired: { label: "Đã hết hạn", tone: "bg-neutral-100 text-neutral-700" },
  paused: { label: "Tạm dừng", tone: "bg-neutral-100 text-neutral-700" },
} as const;
type Status = keyof typeof statuses;

function statusFor(coupon: Coupon): Status {
  const now = Date.now();
  if (coupon.paused) return "paused";
  if (coupon.starts && Date.parse(fromVietnamLocalInput(coupon.starts)) > now) return "upcoming";
  if (coupon.ends && Date.parse(fromVietnamLocalInput(coupon.ends)) <= now) return "expired";
  return "active";
}

function shownDate(value: string) {
  return value ? formatVietnamDateTime(fromVietnamLocalInput(value)) : "";
}

export function CouponWorkspacePreview({ vouchers, trips }: { vouchers: VoucherDto[]; trips: VoucherTrip[] }) {
  const [rows, setRows] = useState(() => vouchers.map(fromDto));
  const [busy, setBusy] = useState(false);
  const [listError, setListError] = useState("");
  const [previewTrip, setPreviewTrip] = useState(trips[0]?.trip_id ?? 0);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<Status | "">("");
  const [draft, setDraft] = useState<Coupon>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [checkoutCode, setCheckoutCode] = useState("");
  const [checkoutError, setCheckoutError] = useState("");
  const [applied, setApplied] = useState<{ code: string; discount: number }>();
  const createButton = useRef<HTMLButtonElement>(null);
  const draftTrigger = useRef<HTMLButtonElement>(null);
  const draftCode = useRef<HTMLInputElement>(null);
  const visible = rows.filter(row => row.code.includes(query.trim().toUpperCase()) && (!status || statusFor(row) === status));

  function openDraft(coupon: Coupon, trigger: HTMLButtonElement) {
    draftTrigger.current = trigger;
    setError("");
    setDraft(coupon);
  }

  async function saveDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || busy) return;
    const code = draft.code.trim().toUpperCase();
    if (!/^[A-Z0-9-]{3,24}$/.test(code)) return setError("Dùng 3–24 ký tự gồm chữ cái, chữ số hoặc dấu gạch ngang.");
    if (draft.starts && draft.ends && draft.starts >= draft.ends) return setError("Giờ kết thúc phải sau giờ bắt đầu.");
    if (draft.limit < draft.used + draft.held) return setError("Giới hạn phải đủ cho lượt đã dùng và đang giữ.");
    setBusy(true);
    setError("");
    try {
      const row = await persistVoucher({ ...draft, code });
      setRows(current => draft.id ? current.map(item => item.id === row.id ? row : item) : [...current, row]);
      setNotice(`Đã lưu ${code}.`);
      setDraft(undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không thể lưu phiếu giảm giá.");
    } finally { setBusy(false); }
  }

  async function togglePause(row: Coupon) {
    setBusy(true);
    setListError("");
    try {
      const current = await persistVoucher({ ...row, paused: !row.paused }, true);
      setRows(previous => previous.map(item => item.id === current.id ? current : item));
      setNotice(`Đã ${current.paused ? "tạm dừng" : "mở lại"} ${current.code}.`);
    } catch (cause) {
      setListError(cause instanceof Error ? cause.message : "Không thể cập nhật phiếu giảm giá.");
    } finally { setBusy(false); }
  }

  function applyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const coupon = rows.find(item => item.code === checkoutCode.trim().toUpperCase());
    setApplied(undefined);
    if (!coupon) return setCheckoutError("Không tìm thấy mã giảm giá.");
    if (statusFor(coupon) !== "active") return setCheckoutError(`Mã ${coupon.code} hiện ${statuses[statusFor(coupon)].label.toLowerCase()}.`);
    if (coupon.tripIds.length && !coupon.tripIds.includes(previewTrip)) return setCheckoutError("Mã này không áp dụng cho tuyến đang chọn.");
    if (coupon.minimum > sampleSubtotal) return setCheckoutError(`Đơn tối thiểu ${formatVnd(coupon.minimum)}.`);
    if (coupon.used + coupon.held >= coupon.limit) return setCheckoutError("Mã đã hết lượt sử dụng.");
    const discount = coupon.kind === "percent" ? Math.floor(sampleSubtotal * coupon.value / 100) : coupon.value;
    if (discount < 1 || discount >= sampleSubtotal) return setCheckoutError("Tổng thanh toán sau giảm phải còn ít nhất 1 đ.");
    setCheckoutError("");
    setApplied({ code: coupon.code, discount });
  }

  return (
    <Dialog.Root open={!!draft} disablePointerDismissal onOpenChange={open => { if (!open && !busy) setDraft(undefined); }}>
      <div className="space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-black sm:text-3xl">Phiếu giảm giá</h1>
            <p className="mt-1 max-w-prose text-sm text-neutral-600">Quản lý mã áp dụng khi khách đặt vé. Lượt đang giữ được trả lại khi đơn hết hạn.</p>
          </div>
          <button ref={createButton} type="button" aria-haspopup="dialog" className={primary} onClick={event => openDraft(emptyDraft, event.currentTarget)}>
            <Plus aria-hidden="true" className="size-4" /> Tạo phiếu
          </button>
        </header>

        {draft && <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 z-40 bg-black/45" />
          <Dialog.Popup initialFocus={draftCode}
            finalFocus={() => draftTrigger.current?.isConnected ? draftTrigger.current : createButton.current}
            className="fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[min(42rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-lg border border-neutral-200 bg-white text-neutral-900 shadow-xl">
            <div className="flex items-center justify-between gap-3 border-b border-neutral-200 px-4 py-2 sm:px-6">
              <Dialog.Title className="text-lg font-bold">{draft.id ? "Chỉnh sửa phiếu" : "Tạo phiếu"}</Dialog.Title>
              <Dialog.Close disabled={busy} aria-label="Đóng form phiếu giảm giá"
                className="grid size-11 shrink-0 place-items-center rounded-md text-neutral-600 hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-forest-dark">
                <X aria-hidden="true" className="size-5" />
              </Dialog.Close>
            </div>
            <form onSubmit={saveDraft} className="flex min-h-0 flex-col">
              <div className="space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="space-y-1 text-sm font-semibold"><span>Mã giảm giá</span>
                    <input ref={draftCode} required maxLength={24} value={draft.code} onChange={event => setDraft({ ...draft, code: event.target.value })} className={control} />
                  </label>
                  <label className="space-y-1 text-sm font-semibold"><span>Loại giảm</span>
                    <select value={draft.kind} onChange={event => setDraft({ ...draft, kind: event.target.value === "fixed" ? "fixed" : "percent", value: event.target.value === "fixed" ? 50000 : 10 })} className={control}>
                      <option value="percent">Phần trăm</option><option value="fixed">Số tiền cố định</option>
                    </select>
                  </label>
                  <label className="space-y-1 text-sm font-semibold"><span>{draft.kind === "percent" ? "Giá trị (%)" : "Giá trị (VNĐ)"}</span>
                    <input required type="number" min={1} max={draft.kind === "percent" ? 99 : 9999999999999} value={draft.value || ""} onChange={event => setDraft({ ...draft, value: Number(event.target.value) })} className={control} />
                  </label>
                  <label className="space-y-1 text-sm font-semibold"><span>Bắt đầu (giờ Việt Nam)</span>
                    <input type="datetime-local" value={draft.starts} onChange={event => setDraft({ ...draft, starts: event.target.value })} className={control} />
                  </label>
                  <label className="space-y-1 text-sm font-semibold"><span>Kết thúc (giờ Việt Nam)</span>
                    <input type="datetime-local" value={draft.ends} onChange={event => setDraft({ ...draft, ends: event.target.value })} className={control} />
                  </label>
                  <label className="space-y-1 text-sm font-semibold"><span>Đơn tối thiểu (VNĐ)</span>
                    <input required type="number" min={0} max={9999999999999} value={draft.minimum} onChange={event => setDraft({ ...draft, minimum: Number(event.target.value) })} className={control} />
                  </label>
                  <label className="space-y-1 text-sm font-semibold"><span>Giới hạn lượt</span>
                    <input required type="number" min={1} max={999999} value={draft.limit || ""} onChange={event => setDraft({ ...draft, limit: Number(event.target.value) })} className={control} />
                  </label>
                </div>
                <fieldset className="border-t border-neutral-200 pt-2">
                  <legend className="pr-2 text-sm font-semibold">Tuyến áp dụng</legend>
                  <p className="text-sm text-neutral-600">Để trống để áp dụng cho tất cả tuyến.</p>
                  <div className="flex flex-wrap gap-x-4">
                    {trips.map(trip => <label key={trip.trip_id} className="flex min-h-11 items-center gap-2 text-sm">
                      <input type="checkbox" checked={draft.tripIds.includes(trip.trip_id)} className="size-4 accent-forest-dark"
                        onChange={event => setDraft({ ...draft, tripIds: event.target.checked
                          ? [...draft.tripIds, trip.trip_id] : draft.tripIds.filter(id => id !== trip.trip_id) })} />
                      {trip.name}
                    </label>)}
                  </div>
                </fieldset>
                {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
              </div>
              <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-neutral-200 px-4 py-3 sm:px-6">
                <Dialog.Close disabled={busy} className={secondary}>Hủy</Dialog.Close>
                <button type="submit" disabled={busy} className={primary}>{busy ? "Đang lưu…" : "Lưu phiếu"}</button>
              </div>
            </form>
          </Dialog.Popup>
        </Dialog.Portal>}

        <section aria-labelledby="coupon-list-heading" className="rounded-[5px] border border-neutral-200 bg-white">
          <div className="flex flex-wrap items-end justify-between gap-4 px-4 py-4 sm:px-5">
            <div>
              <h2 id="coupon-list-heading" className="text-lg font-bold">Danh sách phiếu</h2>
              <p role="status" className="text-sm text-neutral-600">{visible.length} phiếu{notice && ` · ${notice}`}</p>
            </div>
            <div className="grid w-full gap-3 sm:w-auto sm:grid-cols-2">
              <label className="space-y-1 text-sm font-semibold"><span>Tìm theo mã</span>
                <input type="search" value={query} onChange={event => setQuery(event.target.value)} className={control} placeholder="Nhập mã giảm giá" />
              </label>
              <label className="space-y-1 text-sm font-semibold"><span>Trạng thái</span>
                <select value={status} onChange={event => setStatus(event.target.value as Status | "")} className={control}>
                  <option value="">Tất cả</option>
                  {Object.entries(statuses).map(([key, stage]) => <option key={key} value={key}>{stage.label}</option>)}
                </select>
              </label>
            </div>
          </div>
          {listError && <p role="alert" className="px-4 pb-3 text-sm text-red-700">{listError}</p>}
          <ul className="divide-y divide-neutral-200 border-t border-neutral-200">
            {visible.map(row => {
              const state = statuses[statusFor(row)];
              return <li key={row.id} className="grid gap-3 px-4 py-4 sm:px-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-center">
                <div className="min-w-0 break-words"><p className="font-mono text-sm font-bold">{row.code}</p><p className="text-sm text-neutral-600">{row.tripIds.map(id => trips.find(trip => trip.trip_id === id)?.name ?? `Tuyến #${id}`).join(", ") || "Tất cả tuyến"}</p></div>
                <div className="text-sm"><p className="font-bold text-forest-dark">Giảm {row.kind === "percent" ? `${row.value}%` : formatVnd(row.value)}</p>
                  <p className="text-neutral-600">{row.starts || row.ends ? `${shownDate(row.starts) || "Ngay khi mở"} – ${shownDate(row.ends) || "Không giới hạn"}` : "Không giới hạn ngày"}</p></div>
                <div className="text-sm"><span className={`rounded-[5px] px-2 py-1 text-xs font-semibold ${state.tone}`}>{state.label}</span>
                  <p className="mt-1 text-neutral-600">{row.used}/{row.limit} lượt đã dùng{row.held ? ` · ${row.held} đang giữ` : ""}</p></div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" aria-haspopup="dialog" className={secondary} onClick={event => openDraft(row, event.currentTarget)} aria-label={`Sửa ${row.code}`}>Sửa</button>
                  <button type="button" className={secondary} aria-label={`${row.paused ? "Mở lại" : "Tạm dừng"} ${row.code}`}
                    disabled={busy} onClick={() => void togglePause(row)}>{row.paused ? "Mở lại" : "Tạm dừng"}</button>
                </div>
              </li>;
            })}
          </ul>
          {!visible.length && <div className="px-4 py-6 text-sm text-neutral-600">
            <p>Không có phiếu phù hợp.</p>
            <button type="button" className="min-h-11 font-semibold text-forest-dark underline" onClick={() => { setQuery(""); setStatus(""); }}>Xóa bộ lọc</button>
          </div>}
        </section>

        <div className="grid gap-6 lg:grid-cols-2">
          <section aria-labelledby="coupon-checkout-heading" className="min-w-0 rounded-[5px] border border-neutral-200 bg-white p-4 sm:p-5">
            <h2 id="coupon-checkout-heading" className="flex items-center gap-2 text-lg font-bold"><TicketPercent aria-hidden="true" className="size-5 text-forest-dark" /> Thử áp mã khi đặt vé</h2>
            <p className="mt-1 text-sm text-neutral-600">Đơn mẫu 1 ghế · {formatVnd(sampleSubtotal)}</p>
            <form onSubmit={applyCode} className="mt-4 space-y-2">
              <label className="grid gap-1 text-sm font-semibold">Tuyến thử mã
                <select value={previewTrip} className={control} onChange={event => {
                  setPreviewTrip(Number(event.target.value)); setApplied(undefined); setCheckoutError("");
                }}>
                  {!trips.length && <option value={0}>Chưa có tuyến</option>}
                  {trips.map(trip => <option key={trip.trip_id} value={trip.trip_id}>{trip.name}</option>)}
                </select>
              </label>
              <label htmlFor="sample-coupon-code" className="text-sm font-semibold">Mã giảm giá</label>
              <div className="flex flex-wrap gap-2">
                <input id="sample-coupon-code" required maxLength={24} value={checkoutCode} placeholder="Ví dụ TRAIL10"
                  className={`${control} flex-1`} aria-invalid={checkoutError ? true : undefined}
                  aria-describedby={checkoutError ? "sample-coupon-error" : undefined}
                  onChange={event => { setCheckoutCode(event.target.value); setCheckoutError(""); setApplied(undefined); }} />
                <button type="submit" className={secondary}>Áp dụng</button>
              </div>
              {checkoutError && <p id="sample-coupon-error" role="alert" className="text-sm text-red-700">{checkoutError}</p>}
              {applied && <div className="flex flex-wrap items-center gap-x-3 text-sm">
                <p role="status" className="font-semibold text-forest-dark">Đã áp dụng {applied.code}</p>
                <button type="button" className="min-h-11 underline" onClick={() => { setApplied(undefined); setCheckoutCode(""); }}>Bỏ mã</button>
              </div>}
            </form>
          </section>
          <section aria-labelledby="coupon-invoice-heading" className="rounded-[5px] border border-neutral-200 bg-white p-4 sm:p-5">
            <h2 id="coupon-invoice-heading" className="text-lg font-bold">Hóa đơn mẫu</h2>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex justify-between gap-3"><dt>Tạm tính</dt><dd>{formatVnd(sampleSubtotal)}</dd></div>
              {applied && <div className="flex justify-between gap-3 text-forest-dark"><dt>Giảm giá · {applied.code}</dt><dd>−{formatVnd(applied.discount)}</dd></div>}
              <div className="flex flex-wrap justify-between gap-2 border-t border-neutral-200 pt-3 font-bold">
                <dt>Tổng thanh toán</dt><dd className="text-lg text-forest-dark">{formatVnd(sampleSubtotal - (applied?.discount ?? 0))}</dd>
              </div>
            </dl>
          </section>
        </div>
      </div>
    </Dialog.Root>
  );
}
