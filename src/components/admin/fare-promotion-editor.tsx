"use client";

import { useState, type FormEvent } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Pager, SelectField, useResource } from "@/components/staff-ops/shared";
import { farePolicyDraft, fareSaleInstants, parseFarePolicyDraft, GroupFields, SaleFields, type FarePolicyDraft } from "@/components/staff-ops/fare-policy-fields";
import { farePromotionApi, errorMessage, formatVietnamDate } from "@/lib/staff-ops-client";
import { fetchStaffTrips, formatVnd } from "@/lib/catalog-client";
import { groupFare } from "@/lib/group-fare";
import type { FarePolicy } from "@/schemas/fare";
import type { TripPromotionDto } from "@/schemas/promotions";

type Kind = "sale" | "group";
type EditorProps = { kind: Kind; tripId?: number; onClose: () => void; onSaved: () => void };

export function FarePromotionEditor({ kind, tripId, onClose, onSaved }: EditorProps) {
  const [chosen, setChosen] = useState("");
  const [tripPage, setTripPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const selectedTripId = tripId ?? Number(chosen);
  const trips = useResource(tripId ? null : `fare-trips:${tripPage}`, () => fetchStaffTrips({ page: tripPage, pageSize: 50 }));
  const trip = useResource(selectedTripId ? `fare-detail:${selectedTripId}` : null, () => farePromotionApi.read(selectedTripId));
  const error = [trips, trip].find(item => item.error);
  const activeTrips = trips.data?.items.filter(item => item.is_active) ?? [];

  return <Dialog.Root open onOpenChange={open => { if (!open && !busy) onClose(); }}><Dialog.Portal>
    <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/50" />
    <Dialog.Popup className="fixed top-1/2 left-1/2 z-50 max-h-[95dvh] w-[min(54rem,calc(100%_-_1rem))] -translate-x-1/2 -translate-y-1/2 space-y-4 overflow-y-auto rounded-lg bg-white p-4 text-neutral-900 shadow-lg sm:p-6">
      <div className="flex items-center justify-between gap-2">
        <Dialog.Title className="text-xl font-bold">{kind === "sale" ? "Giảm giá tuyến trekking" : "Giảm khi mua nhiều ghế"}</Dialog.Title>
        <Button type="button" variant="ghost" size="icon" aria-label="Đóng" onClick={onClose} disabled={busy}><X /></Button>
      </div>
      {!tripId && <fieldset disabled={busy}>
        <SelectField id="fare-trip" label="Tuyến trekking" value={chosen} onChange={setChosen} disabled={trips.loading}
          options={[
            { value: "", label: trips.loading ? "Đang tải tuyến…" : trips.data && !activeTrips.length ? "Trang này chưa có tuyến đang mở" : "Chọn tuyến" },
            ...activeTrips.map(item => ({ value: String(item.trip_id), label: `#${item.trip_id} · ${item.name}` })),
          ]} />
        {trips.data && <Pager {...trips.data.pagination} onChange={page => { setTripPage(page); setChosen(""); }} />}
      </fieldset>}
      {trip.loading && <p role="status">Đang tải giá tuyến…</p>}
      {error && <div role="alert">{error.error} <button type="button" className="underline" onClick={error.reload}>Thử lại</button></div>}
      {trip.data ? <FareForm key={`${kind}:${trip.data.trip_id}`} trip={trip.data} {...{ kind, busy, setBusy, onClose, onSaved }} creating={!tripId} /> :
        <div className="flex justify-end"><Button variant="outline" onClick={onClose}>Hủy</Button></div>}
    </Dialog.Popup>
  </Dialog.Portal></Dialog.Root>;
}

function FareForm({ kind, trip, busy, setBusy, creating, onClose, onSaved }: Omit<EditorProps, "tripId"> & {
  trip: TripPromotionDto; busy: boolean; setBusy: (value: boolean) => void; creating: boolean;
}) {
  const [basePrice, setBasePrice] = useState(trip.base_price);
  const [draft, setDraft] = useState(() => {
    const value = farePolicyDraft(trip.fare_policy);
    if (creating && kind === "sale") value.saleEnabled = true;
    if (creating && kind === "group" && !value.groupEnabled) {
      value.groupEnabled = true;
      value.tiers = [{ key: 0, min: "2", percent: "" }];
    }
    return value;
  });
  const [error, setError] = useState("");
  const originalSale = trip.fare_policy?.sale ?? null;
  const readOnly = !trip.is_active;

  async function save(event: FormEvent) {
    event.preventDefault();
    if (readOnly || busy) return;
    setError("");
    try {
      const baseline = farePolicyDraft(trip.fare_policy);
      const changedSale = kind === "sale" && (draft.saleEnabled !== baseline.saleEnabled || (draft.saleEnabled
        && (draft.price !== baseline.price || draft.starts !== baseline.starts || draft.ends !== baseline.ends)));
      const changedGroup = kind === "group" && (draft.groupEnabled !== baseline.groupEnabled || (draft.groupEnabled
        && JSON.stringify(draft.tiers) !== JSON.stringify(baseline.tiers)));
      const changedPrice = kind === "sale" && basePrice !== trip.base_price;
      const policy = changedSale || changedGroup ? parseFarePolicyDraft(draft, kind, originalSale) : null;
      const sale = changedSale ? policy?.sale : originalSale;
      if ((changedSale || changedPrice) && sale && BigInt(sale.price) >= BigInt(basePrice)) {
        throw new Error("Giá ưu đãi phải thấp hơn giá gốc.");
      }
      if (!changedSale && !changedGroup && !changedPrice) { onClose(); return; }
      setBusy(true);
      await farePromotionApi.update(trip.trip_id, {
        ...(changedSale ? { fare_sale: policy?.sale ?? null } : {}),
        ...(changedGroup ? { fare_tiers: policy?.tiers ?? [] } : {}),
        ...(changedPrice ? { base_price: basePrice } : {}),
      });
      onSaved();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }
  return <form onSubmit={save} className="space-y-5">
    <p className="text-sm font-semibold">{trip.name}{readOnly && " · Tuyến tạm ẩn"}</p>
    <div className="grid items-start gap-4 md:grid-cols-[3fr_2fr]">
      <fieldset disabled={readOnly || busy} className="min-w-0">
        {kind === "sale" ? <SaleFields value={draft} onChange={setDraft} basePrice={basePrice} originalSale={originalSale} onBasePriceChange={setBasePrice} /> :
          <GroupFields value={draft} onChange={setDraft} />}
        {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      </fieldset>
      <FareSummary kind={kind} regular={basePrice} draft={draft} originalSale={originalSale} />
    </div>
    <div className="flex justify-end gap-2 border-t pt-4">
      <Button variant="outline" type="button" disabled={busy} onClick={onClose}>{readOnly ? "Đóng" : "Hủy"}</Button>
      {!readOnly && <Button variant="brand" type="submit" isLoading={busy}>Lưu khuyến mãi</Button>}
    </div>
  </form>;
}

function FareSummary({ kind, regular, draft, originalSale }: { kind: Kind; regular: string; draft: FarePolicyDraft; originalSale: FarePolicy["sale"] }) {
  const [now] = useState(Date.now);
  const validRegular = /^\d{1,14}$/.test(regular);
  const sale = validRegular && draft.saleEnabled && /^[1-9]\d{0,12}$/.test(draft.price) && BigInt(draft.price) < BigInt(regular);
  const { starts_at, ends_at } = fareSaleInstants(draft, originalSale);
  const starts = Date.parse(starts_at);
  const ends = Date.parse(ends_at);
  const active = sale && starts <= now && now < ends;
  const price = (kind === "sale" ? sale : active) ? draft.price : regular;
  return <aside className="space-y-2 rounded-lg bg-green-50 p-4 text-sm text-forest-dark">
    <h3 className="font-bold">Tóm tắt</h3>
    {validRegular && <p>{kind === "sale" && sale && <del className="mr-2">{formatVnd(regular)}</del>}<strong>{formatVnd(price)}</strong> / ghế</p>}
    {kind === "sale" && draft.saleEnabled && starts < ends && <p>{formatVietnamDate(new Date(starts).toISOString())} – {formatVietnamDate(new Date(ends).toISOString())} (giờ Việt Nam)</p>}
    {kind === "group" && (!draft.groupEnabled ? <p>Chưa có bậc giảm.</p> : <>
      <p>Tổng trước voucher</p>
      {draft.tiers.map(tier => {
        const min = Number(tier.min), percent = Number(tier.percent);
        if (!validRegular || !Number.isInteger(min) || min < 2 || min > 50 || !Number.isInteger(percent) || percent < 1 || percent > 99) return null;
        const total = groupFare(price, min, [{ min_seats: min, percent }]).total;
        return <p key={tier.key}>{min} ghế · giảm {percent}% · <strong>{formatVnd(String(total))}</strong></p>;
      })}
    </>)}
  </aside>;
}
