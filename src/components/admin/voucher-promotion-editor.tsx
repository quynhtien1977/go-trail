"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Drawer, useResource } from "@/components/staff-ops/shared";
import { filterControlClass } from "@/components/ui/filter-toolbar";
import { fetchStaffTrips, formatVnd, formatVietnamDateTime } from "@/lib/catalog-client";
import { fromVietnamLocalInput, toVietnamLocalInput } from "@/lib/staff-ops-client";
import { voucherWriteSchema, type VoucherDto, type VoucherWrite } from "@/schemas/fare";

const empty: VoucherWrite = { code: "", kind: "percent", value: "", minimum: "0", starts_at: null,
  ends_at: null, usage_limit: 50, trip_ids: [], paused: false };

async function voucherRequest(id: number | undefined, changes?: Partial<VoucherWrite>): Promise<VoucherDto> {
  const response = await fetch(id ? "/api/admin/vouchers/" + id : "/api/admin/vouchers", changes ? {
    method: id ? "PATCH" : "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(changes),
  } : { cache: "no-store" });
  const body = await response.json();
  if (!response.ok || !body.data) throw new Error(body.error?.message ?? "Không xử lý được voucher.");
  return body.data;
}

async function loadTripOptions() {
  const first = await fetchStaffTrips({ pageSize: 50 });
  const trips = [...first.items];
  for (let page = 2; page <= first.pagination.totalPages; page++) {
    trips.push(...(await fetchStaffTrips({ page, pageSize: 50 })).items);
  }
  return trips;
}

export function VoucherPromotionEditor({ id, onClose, onSaved }: {
  id?: number; onClose: () => void; onSaved: () => void;
}) {
  const resource = useResource(id ? "voucher-" + id : null, () => voucherRequest(id));
  const [busy, setBusy] = useState(false);
  return <Drawer open wide title={id ? "Chỉnh sửa voucher" : "Tạo voucher"} onClose={onClose} busy={busy}>
    {resource.error ? <div role="alert"><p>{resource.error}</p><Button onClick={resource.reload}>Thử lại</Button></div>
      : id && !resource.data ? <p role="status">Đang tải voucher…</p>
      : <VoucherForm voucher={resource.data} busy={busy} setBusy={setBusy} onClose={onClose} onSaved={onSaved} />}
  </Drawer>;
}

function VoucherForm({ voucher, busy, setBusy, onClose, onSaved }: {
  voucher?: VoucherDto; busy: boolean; setBusy: (value: boolean) => void; onClose: () => void; onSaved: () => void;
}) {
  const [draft, setDraft] = useState<VoucherWrite>(() => voucher ? { code: voucher.code, kind: voucher.kind, value: voucher.value, minimum: voucher.minimum,
    starts_at: voucher.starts_at, ends_at: voucher.ends_at, usage_limit: voucher.usage_limit, trip_ids: voucher.trip_ids, paused: voucher.paused } : empty);
  const [limit, setLimit] = useState(String(draft.usage_limit));
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<keyof VoucherWrite, string>>>({});
  const [error, setError] = useState("");
  const [scoped, setScoped] = useState(!!draft.trip_ids.length);
  const [query, setQuery] = useState("");
  const trips = useResource(scoped ? "voucher-scope-trips" : null, loadTripOptions);
  const totalUsed = (voucher?.held_count ?? 0) + (voucher?.paid_count ?? 0);
  const shownTrips = trips.data?.filter(trip => draft.trip_ids.includes(trip.trip_id) || trip.name.toLocaleLowerCase("vi").includes(query.trim().toLocaleLowerCase("vi")));
  function change<K extends keyof VoucherWrite>(field: K, value: VoucherWrite[K]) {
    setDraft(current => ({ ...current, [field]: value }));
    setFieldErrors(current => ({ ...current, [field]: undefined }));
  }
  async function save(changes: Partial<VoucherWrite>) {
    setBusy(true);
    setError("");
    try { await voucherRequest(voucher?.voucher_id, changes); onSaved(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Không lưu được voucher."); }
    finally { setBusy(false); }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    const candidate = { ...draft, usage_limit: Number(limit), trip_ids: scoped ? draft.trip_ids : [] };
    const errors: typeof fieldErrors = {};
    if (draft.starts_at && draft.ends_at && Date.parse(draft.ends_at) <= Date.parse(draft.starts_at)) errors.ends_at = "Giờ kết thúc phải sau giờ bắt đầu.";
    if (scoped && !draft.trip_ids.length) errors.trip_ids = "Chọn ít nhất một tuyến.";
    if (draft.trip_ids.length > 100) errors.trip_ids = "Chọn tối đa 100 tuyến.";
    if (candidate.usage_limit < totalUsed) errors.usage_limit = "Giới hạn phải đủ cho lượt đã dùng và đang giữ.";
    if (!/^[A-Z0-9-]{3,24}$/.test(draft.code.trim().toUpperCase())) errors.code = "Dùng 3–24 chữ cái, chữ số hoặc dấu gạch ngang.";
    const checked = voucherWriteSchema.safeParse(candidate);
    setFieldErrors(errors);
    if (Object.keys(errors).length) return;
    if (!checked.success) { setError("Kiểm tra mã, mức giảm, số tiền tối thiểu và giới hạn lượt."); return; }
    void save({ ...checked.data, paused: voucher ? undefined : checked.data.paused });
  }

  return <form onSubmit={submit} className="space-y-4">
    <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <fieldset disabled={busy} className="min-w-0 space-y-4 rounded-lg border border-neutral-200 p-4">
        <Input id="promotion-voucher-code" label="Mã giảm giá" required maxLength={24} value={draft.code} error={fieldErrors.code} onChange={event => change("code", event.target.value)} />
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm font-semibold">Loại giảm<select className={filterControlClass} value={draft.kind} onChange={event => change("kind", event.target.value === "fixed" ? "fixed" : "percent")}><option value="percent">Phần trăm</option><option value="fixed">Số tiền cố định</option></select></label>
          <Input id="promotion-voucher-value" label={draft.kind === "percent" ? "Mức giảm (%)" : "Mức giảm (VNĐ)"} type="number" min={1} max={draft.kind === "percent" ? 99 : 9999999999999} required value={draft.value} onChange={event => change("value", event.target.value)} />
          <Input id="promotion-voucher-minimum" label="Đơn tối thiểu (VNĐ)" type="number" min={0} max={9999999999999} required value={draft.minimum} onChange={event => change("minimum", event.target.value)} />
          <Input id="promotion-voucher-limit" label="Giới hạn lượt" type="number" min={1} max={999999} required value={limit} error={fieldErrors.usage_limit} onChange={event => { setLimit(event.target.value); setFieldErrors(current => ({ ...current, usage_limit: undefined })); }} />
          <Input id="promotion-voucher-start" label="Bắt đầu (giờ Việt Nam)" type="datetime-local" value={draft.starts_at ? toVietnamLocalInput(draft.starts_at) : ""} onChange={event => change("starts_at", event.target.value ? fromVietnamLocalInput(event.target.value) : null)} />
          <Input id="promotion-voucher-end" label="Kết thúc (giờ Việt Nam)" type="datetime-local" value={draft.ends_at ? toVietnamLocalInput(draft.ends_at) : ""} error={fieldErrors.ends_at} onChange={event => change("ends_at", event.target.value ? fromVietnamLocalInput(event.target.value) : null)} />
        </div>
        <label className="grid gap-1 text-sm font-semibold">Tuyến áp dụng<select className={filterControlClass} value={scoped ? "selected" : "all"} onChange={event => setScoped(event.target.value === "selected")}><option value="all">Tất cả tuyến</option><option value="selected">Chọn tuyến</option></select></label>
        {scoped && <div className="space-y-2">
          {trips.loading && <p role="status">Đang tải tuyến…</p>}
          {trips.error && <p role="alert">{trips.error} <button type="button" onClick={trips.reload} className="underline">Thử lại</button></p>}
          {trips.data && <><Input id="promotion-voucher-trip-query" type="search" label="Tìm tuyến" value={query} onChange={event => setQuery(event.target.value)} />
            <div className="max-h-48 overflow-y-auto rounded border border-neutral-200 px-3">
              {shownTrips?.map(trip => <label key={trip.trip_id} className="flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 accent-forest-dark" checked={draft.trip_ids.includes(trip.trip_id)}
                  onChange={event => change("trip_ids", event.target.checked ? [...draft.trip_ids, trip.trip_id] : draft.trip_ids.filter(id => id !== trip.trip_id))} />{trip.name}
              </label>)}
              {!shownTrips?.length && <p className="py-2 text-sm">Không tìm thấy tuyến.</p>}
            </div></>}
          {fieldErrors.trip_ids && <p role="alert" className="text-sm text-red-700">{fieldErrors.trip_ids}</p>}
        </div>}
      </fieldset>
      <aside className="self-start space-y-2 rounded-lg bg-emerald-50 p-4 text-sm text-forest-dark">
        <h3 className="font-bold">Tóm tắt voucher</h3>
        <p className="break-words">{draft.code.trim().toUpperCase() || "Chưa nhập mã"}</p>
        {draft.value && <p className="font-semibold">Giảm {draft.kind === "percent" ? draft.value + "%" : formatVnd(draft.value)}</p>}
        {Number(draft.minimum) > 0 && <p>Đơn từ {formatVnd(draft.minimum)}</p>}
        <p>{scoped ? draft.trip_ids.length + " tuyến đã chọn" : "Tất cả tuyến"}</p>
        <p>{draft.starts_at ? formatVietnamDateTime(draft.starts_at) : "Áp dụng ngay"} → {draft.ends_at ? formatVietnamDateTime(draft.ends_at) : "Không giới hạn ngày"}</p>
        {voucher ? <p>{voucher.paid_count} đã dùng · {voucher.held_count} đang giữ · {Math.max(0, Number(limit) - totalUsed)} còn lại theo giới hạn</p> : <p>{limit || "0"} lượt tối đa</p>}
        {voucher?.paused && <p className="font-semibold">Đang tạm dừng</p>}
      </aside>
    </div>
    {error && <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    <div className="flex flex-wrap justify-end gap-2">
      {voucher && <Button type="button" variant="outline" disabled={busy} onClick={() => void save({ paused: !voucher.paused })}>{voucher.paused ? "Mở lại voucher" : "Tạm dừng voucher"}</Button>}
      <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Hủy</Button>
      <Button type="submit" variant="brand" isLoading={busy}>Lưu voucher</Button>
    </div>
  </form>;
}
