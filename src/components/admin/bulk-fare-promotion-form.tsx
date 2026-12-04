"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { GroupFields, SaleFields, farePolicyDraft, fareSaleValue, parseFarePolicyDraft } from "@/components/staff-ops/fare-policy-fields";
import { useResource } from "@/components/staff-ops/shared";
import { fetchStaffTrips, formatVnd } from "@/lib/catalog-client";
import { errorMessage, farePromotionApi } from "@/lib/staff-ops-client";
import { maxPromotionTrips } from "@/schemas/promotions";
import { routeSalePrice } from "@/lib/route-sale-price";

async function loadActiveTrips() {
  const first = await fetchStaffTrips({ pageSize: 50, view: "options" });
  const trips = [...first.items];
  for (let page = 2; page <= first.pagination.totalPages; page++) {
    trips.push(...(await fetchStaffTrips({ page, pageSize: 50, view: "options" })).items);
  }
  return trips.filter(trip => trip.is_active);
}

function searchKey(value: string) {
  return value.trim().toLocaleLowerCase("vi").normalize("NFD").replace(/\p{M}/gu, "").replaceAll("đ", "d");
}

export function BulkFarePromotionForm({ kind, busy, setBusy, onClose, onSaved }: {
  kind: "sale" | "group"; busy: boolean; setBusy: (value: boolean) => void; onClose: () => void; onSaved: () => void;
}) {
  const trips = useResource("promotion-trips", loadActiveTrips);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<number[]>([]);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState(() => ({
    ...farePolicyDraft(),
    saleEnabled: kind === "sale",
    groupEnabled: kind === "group",
    tiers: kind === "group" ? [{ key: 0, min: "2", percent: "" }] : [],
  }));
  const matches = trips.data?.filter(trip => searchKey(trip.name + " " + trip.city).includes(searchKey(query))) ?? [];
  const selected = trips.data?.filter(trip => picked.includes(trip.trip_id)) ?? [];
  const availableMatches = matches.filter(trip => !picked.includes(trip.trip_id));
  const lowestPrice = selected.reduce((lowest, trip) => !lowest || BigInt(trip.base_price) < BigInt(lowest) ? trip.base_price : lowest, "");
  const sale = kind === "sale" ? fareSaleValue(draft) : null;
  const invalidSale = sale ? selected.filter(trip => routeSalePrice(trip.base_price, sale) === null) : [];

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!picked.length || busy || invalidSale.length) return;
    setError("");
    try {
      const policy = parseFarePolicyDraft(draft, kind);
      if (!policy || (kind === "sale" && !policy.sale)) return;
      setBusy(true);
      if (kind === "sale" && policy.sale) {
        await farePromotionApi.apply({ kind, trip_ids: picked, fare_sale: policy.sale });
      } else if (kind === "group") {
        await farePromotionApi.apply({ kind, trip_ids: picked, fare_tiers: policy.tiers });
      }
      onSaved();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return <form onSubmit={save} className="space-y-5">
    <fieldset disabled={busy} className="min-w-0 space-y-3 rounded-lg border p-4">
      <legend className="px-1 font-bold">Tuyến trekking áp dụng</legend>
      <Input id="promotion-trip-search" label="Tìm theo tên tuyến hoặc tỉnh/thành" type="search" value={query}
        onChange={event => setQuery(event.target.value)} />
      <div className="flex flex-wrap items-center gap-x-4 text-sm">
        {trips.data && <p className="mr-auto font-semibold" role="status">Đã chọn {picked.length}/{trips.data.length} tuyến</p>}
        <button type="button" className="min-h-11 font-semibold text-forest-dark underline disabled:opacity-50"
          disabled={!availableMatches.length || picked.length + availableMatches.length > maxPromotionTrips}
          onClick={() => setPicked([...picked, ...availableMatches.map(trip => trip.trip_id)])}>Chọn tất cả kết quả</button>
        {picked.length > 0 && <button type="button" className="min-h-11 underline" onClick={() => setPicked([])}>Bỏ chọn</button>}
      </div>
      {trips.loading && <p role="status">Đang tải tuyến…</p>}
      {trips.error && <p role="alert">{trips.error} <button type="button" className="underline" onClick={trips.reload}>Thử lại</button></p>}
      {trips.data && <div className="max-h-52 overflow-y-auto rounded-md border px-3">
        {matches.map(trip => <label key={trip.trip_id} className="flex min-h-11 items-center gap-3 border-b py-2 text-sm last:border-0">
          <input type="checkbox" className="size-4 shrink-0 accent-forest-dark" checked={picked.includes(trip.trip_id)}
            disabled={picked.length >= maxPromotionTrips && !picked.includes(trip.trip_id)}
            onChange={event => setPicked(current => event.target.checked ? [...current, trip.trip_id] : current.filter(id => id !== trip.trip_id))} />
          <span className="min-w-0 flex-1 break-words font-semibold">{trip.name} <span className="font-normal text-neutral-600">· {trip.city}</span></span>
          <span className="shrink-0">{formatVnd(trip.base_price)}</span>
        </label>)}
        {!matches.length && <p className="py-3 text-sm text-neutral-600">Không tìm thấy tuyến phù hợp.</p>}
      </div>}
    </fieldset>
    <div className="grid items-start gap-4 md:grid-cols-[3fr_2fr]">
      <fieldset disabled={busy} className="min-w-0">
        {kind === "sale" ? <SaleFields bulk value={draft} onChange={setDraft} basePrice={lowestPrice} />
          : <GroupFields bulk value={draft} onChange={setDraft} />}
      </fieldset>
      <aside className="space-y-2 rounded-lg bg-emerald-50 p-4 text-sm text-forest-dark">
        <h3 className="font-bold">Phạm vi áp dụng</h3>
        {selected.length ? <ul className="max-h-36 list-disc overflow-y-auto pl-4">
          {selected.map(trip => {
            const preview = sale && routeSalePrice(trip.base_price, sale);
            return <li key={trip.trip_id} className="break-words">{trip.name}
              {preview && <span className="block"><del>{formatVnd(trip.base_price)}</del> → <strong>{formatVnd(preview)}</strong>/ghế</span>}
            </li>;
          })}
        </ul> : <p>Chưa chọn tuyến.</p>}
        <p>Cấu hình mới sẽ thay thế ưu đãi cùng loại trên các tuyến đã chọn.</p>
        {kind === "sale" && draft.saleMode === "price" && lowestPrice && <p>Giá ưu đãi phải thấp hơn {formatVnd(lowestPrice)}/ghế, mức giá gốc thấp nhất trong các tuyến đã chọn.</p>}
      </aside>
    </div>
    {invalidSale.length > 0 && <p role="alert" className="text-sm text-red-700">Giá ưu đãi chưa thấp hơn giá gốc của {invalidSale.map(trip => trip.name).join(", ")}.</p>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    <div className="flex flex-wrap justify-end gap-2 border-t pt-4">
      <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Hủy</Button>
      <Button type="submit" variant="brand" isLoading={busy} disabled={!picked.length || !!invalidSale.length}>Áp dụng cho {picked.length} tuyến</Button>
    </div>
  </form>;
}
