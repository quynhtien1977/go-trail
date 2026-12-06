"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { GroupFields, SaleFields, farePolicyDraft, fareSaleValue, parseFarePolicyDraft } from "@/components/staff-ops/fare-policy-fields";
import { useResource } from "@/components/staff-ops/shared";
import { formatVnd } from "@/lib/catalog-client";
import { errorMessage, farePromotionApi } from "@/lib/staff-ops-client";
import type { BulkTripPromotionInput, PromotionCampaignDto } from "@/schemas/promotions";
import { routeSalePrice } from "@/lib/route-sale-price";
import { loadPromotionTrips, PromotionTripPicker } from "./promotion-trip-picker";

export function BulkFarePromotionForm({ kind, campaign, busy, setBusy, onClose, onSaved }: {
  kind: "sale" | "group"; busy: boolean; setBusy: (value: boolean) => void; onClose: () => void; onSaved: () => void;
  campaign?: PromotionCampaignDto;
}) {
  const trips = useResource("promotion-trips", loadPromotionTrips);
  const [name, setName] = useState(campaign?.name ?? "");
  const [picked, setPicked] = useState<number[]>(() => campaign?.trips.map(trip => trip.trip_id) ?? []);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState(() => campaign ? farePolicyDraft(campaign.policy) : ({
    ...farePolicyDraft(),
    saleEnabled: kind === "sale",
    groupEnabled: kind === "group",
    tiers: kind === "group" ? [{ key: 0, min: "2", percent: "" }] : [],
  }));
  const selected = trips.data?.filter(trip => picked.includes(trip.trip_id)) ?? [];
  const lowestPrice = selected.reduce((lowest, trip) => !lowest || BigInt(trip.base_price) < BigInt(lowest) ? trip.base_price : lowest, "");
  const sale = kind === "sale" ? fareSaleValue(draft) : null;
  const invalidSale = sale ? selected.filter(trip => routeSalePrice(trip.base_price, sale) === null) : [];
  const canSave = name.trim() && picked.length > 0 && selected.length === picked.length
    && selected.every(trip => trip.is_active) && invalidSale.length === 0;

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!canSave || busy) return;
    setError("");
    try {
      const policy = parseFarePolicyDraft(draft, kind, campaign?.policy);
      if (!policy || (kind === "sale" && !policy.sale)) return;
      setBusy(true);
      const shared = { name: name.trim(), trip_ids: picked };
      const input: BulkTripPromotionInput = kind === "sale" && policy.sale ? { ...shared, kind, fare_sale: policy.sale }
        : { ...shared, kind: "group", fare_tiers: policy.tiers, fare_tier_window: policy.tier_window ?? null };
      if (campaign) await farePromotionApi.editCampaign(campaign.campaign_id, input);
      else await farePromotionApi.apply(input);
      onSaved();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return <form onSubmit={save} className="@container space-y-5">
    <Input id="promotion-program-name" label="Tên chương trình" required maxLength={160} value={name}
      disabled={busy} onChange={event => setName(event.target.value)} />
    <fieldset disabled={busy} className="min-w-0 space-y-3 rounded-[8px] border border-[#D8E2EF] p-3 sm:p-4">
      <legend className="px-1 font-bold">Tuyến áp dụng</legend>
      {trips.loading && <p role="status">Đang tải tuyến…</p>}
      {trips.error && <p role="alert">{trips.error} <button type="button" className="underline" onClick={trips.reload}>Thử lại</button></p>}
      {trips.data && <PromotionTripPicker trips={trips.data} picked={picked} onChange={setPicked} showPrices />}
      {selected.some(trip => !trip.is_active) && <p className="text-sm text-amber-800">Bỏ chọn tuyến tạm ẩn để lưu cấu hình.</p>}
    </fieldset>
    <div className="grid items-start gap-4 @3xl:grid-cols-[3fr_2fr]">
      <fieldset disabled={busy} className="min-w-0">
        {kind === "sale" ? <SaleFields bulk value={draft} onChange={setDraft} basePrice={lowestPrice} />
          : <GroupFields bulk value={draft} onChange={setDraft} />}
      </fieldset>
      <aside className="space-y-2 rounded-[8px] bg-[#F3F6FB] p-4 text-sm text-[#263449]">
        <h3 className="font-bold">Phạm vi áp dụng</h3>
        {selected.length ? <ul className="max-h-36 list-disc overflow-y-auto pl-4">
          {selected.map(trip => {
            const preview = sale && routeSalePrice(trip.base_price, sale);
            return <li key={trip.trip_id} className="break-words">{trip.name}
              {preview && <span className="block"><del>{formatVnd(trip.base_price)}</del> → <strong>{formatVnd(preview)}</strong>/ghế</span>}
            </li>;
          })}
        </ul> : <p>Chưa chọn tuyến.</p>}
        <p>Mỗi tuyến có thể tham gia nhiều đợt. Lịch áp dụng của các chương trình cùng loại phải tách nhau.</p>
        {kind === "sale" && draft.saleMode === "price" && lowestPrice && <p>Giá ưu đãi phải thấp hơn {formatVnd(lowestPrice)}/ghế, mức giá gốc thấp nhất trong các tuyến đã chọn.</p>}
      </aside>
    </div>
    {invalidSale.length > 0 && <p role="alert" className="text-sm text-red-700">Giá ưu đãi chưa thấp hơn giá gốc của {invalidSale.map(trip => trip.name).join(", ")}.</p>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    <div className="flex flex-wrap justify-end gap-2 border-t pt-4">
      <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Hủy</Button>
      <Button type="submit" variant="brand" isLoading={busy} disabled={!canSave}>{campaign ? "Lưu chương trình" : "Tạo chương trình"}</Button>
    </div>
  </form>;
}
