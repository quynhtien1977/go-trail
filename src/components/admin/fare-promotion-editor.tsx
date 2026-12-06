"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useResource } from "@/components/staff-ops/shared";
import { BulkFarePromotionForm } from "./bulk-fare-promotion-form";
import { farePolicyDraft, fareSaleInstants, fareSaleValue, parseFarePolicyDraft, GroupFields, SaleFields, type FarePolicyDraft } from "@/components/staff-ops/fare-policy-fields";
import { farePromotionApi, errorMessage, formatVietnamDate } from "@/lib/staff-ops-client";
import { formatVnd } from "@/lib/catalog-client";
import { groupFare } from "@/lib/group-fare";
import { routeSalePrice } from "@/lib/route-sale-price";
import { cn } from "@/lib/utils";
import type { FarePolicy } from "@/schemas/fare";
import type { PromotionStatus, TripApplicableVoucher, TripPromotionDto } from "@/schemas/promotions";

type Kind = "sale" | "group";
type EditorActions = {
  busy: boolean;
  setBusy: (value: boolean) => void;
  onClose: () => void;
  onSaved: () => void;
  onOpenCampaign?: (id: number, kind?: Kind) => void;
  onOpenVoucher?: (id: number, code: string) => void;
};

const statusLabels: Record<PromotionStatus, string> = {
  active: "Đang áp dụng",
  upcoming: "Chưa bắt đầu",
  expired: "Đã kết thúc",
  paused: "Tạm dừng",
  exhausted: "Hết lượt",
  unavailable: "Không khả dụng",
};

const statusBadgeTones: Record<PromotionStatus, string> = {
  active: "bg-[#E8F5E9] text-[#186734]",
  upcoming: "bg-[#E8EEF8] text-[#2458A6]",
  paused: "bg-[#FFF8E1] text-[#8A5A00]",
  expired: "bg-[#F5F5F5] text-[#616161]",
  exhausted: "bg-[#F5F5F5] text-[#616161]",
  unavailable: "bg-[#F5F5F5] text-[#616161]",
};

function OfferStatusPill({ status }: { status: PromotionStatus }) {
  return (
    <span className={cn("inline-block whitespace-nowrap rounded-[5px] px-2 py-0.5 text-xs font-semibold", statusBadgeTones[status])}>
      {statusLabels[status]}
    </span>
  );
}

export function FarePromotionEditor({ kind, tripId, ...actions }: EditorActions & { kind: Kind; tripId?: number }) {
  const trip = useResource(tripId ? `fare-detail:${tripId}` : null, () => farePromotionApi.read(tripId!));

  if (!tripId) return <BulkFarePromotionForm kind={kind} {...actions} />;
  if (trip.error) return <div role="alert" className="space-y-2"><p>{trip.error}</p><Button variant="outline" onClick={trip.reload}>Thử lại</Button></div>;
  if (!trip.data) return <p role="status">Đang tải giá tuyến…</p>;
  return <FareForm key={`${kind}:${trip.data.trip_id}`} trip={trip.data} kind={kind} {...actions} />;
}

function FareForm({ kind, trip, busy, setBusy, onClose, onSaved, onOpenCampaign, onOpenVoucher }: EditorActions & { kind: Kind; trip: TripPromotionDto }) {
  const [basePrice, setBasePrice] = useState(trip.base_price);
  const [draft, setDraft] = useState(() => farePolicyDraft(trip.fare_policy));
  const [error, setError] = useState("");
  const originalSale = trip.fare_policy?.sale ?? null;
  const readOnly = !trip.is_active;
  const programId = trip.campaign_ids?.[kind];
  const activeCampaign = trip.campaigns?.[kind];
  const groupCampaign = trip.campaigns?.group;
  const groupProgramId = trip.campaign_ids?.group;
  const groupTiers = trip.fare_policy?.tiers ?? [];
  const groupWindow = trip.fare_policy?.tier_window;
  const vouchers = trip.vouchers ?? [];

  async function save(event: FormEvent) {
    event.preventDefault();
    if (readOnly || busy) return;
    setError("");
    try {
      const baseline = farePolicyDraft(trip.fare_policy);
      const changedSale = kind === "sale" && (draft.saleEnabled !== baseline.saleEnabled || (draft.saleEnabled
        && (draft.saleMode !== baseline.saleMode || (draft.saleMode === "price" ? draft.price !== baseline.price : draft.percent !== baseline.percent)
          || draft.starts !== baseline.starts || draft.ends !== baseline.ends)));
      const changedGroup = kind === "group" && (draft.groupEnabled !== baseline.groupEnabled || (draft.groupEnabled
        && (draft.groupStarts !== baseline.groupStarts || draft.groupEnds !== baseline.groupEnds
          || JSON.stringify(draft.tiers) !== JSON.stringify(baseline.tiers))));
      const changedPrice = kind === "sale" && basePrice !== trip.base_price;
      const policy = changedSale || changedGroup ? parseFarePolicyDraft(draft, kind, trip.fare_policy) : null;
      const sale = changedSale ? policy?.sale : originalSale;
      if ((changedSale || changedPrice) && sale && !routeSalePrice(basePrice, sale)) {
        throw new Error("Giá ưu đãi phải thấp hơn giá gốc.");
      }
      if (!changedSale && !changedGroup && !changedPrice) { onClose(); return; }
      setBusy(true);
      await farePromotionApi.update(trip.trip_id, {
        ...(changedSale ? { fare_sale: policy?.sale ?? null } : {}),
        ...(changedGroup ? { fare_tiers: policy?.tiers ?? [], fare_tier_window: policy?.tier_window ?? null } : {}),
        ...(changedPrice ? { base_price: basePrice } : {}),
      });
      onSaved();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  const validRegular = /^\d{1,14}$/.test(basePrice);
  const terms = draft.saleEnabled ? fareSaleValue(draft) : null;
  const computedSale = validRegular && terms ? routeSalePrice(basePrice, terms) : null;
  const referenceSeatPrice = computedSale ?? basePrice;

  return <form onSubmit={save} className="@container space-y-5">
    <p className="text-base font-semibold text-[#263449]">{trip.name}{readOnly && " · Tuyến tạm ẩn"}</p>
    {programId && <div className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[#D8E2EF] bg-[#F3F6FB] p-3 text-sm">
      <div className="min-w-0 space-y-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-semibold text-[#1A4280]">
            {activeCampaign ? `${activeCampaign.name} (#${programId})` : `Ưu đãi thuộc chương trình #${programId}.`}
          </p>
          {activeCampaign && <OfferStatusPill status={activeCampaign.status} />}
        </div>
        {activeCampaign?.starts_at && activeCampaign?.ends_at && (
          <p className="text-xs tabular-nums text-[#3D4E66]">
            {formatVietnamDate(activeCampaign.starts_at)} – {formatVietnamDate(activeCampaign.ends_at)} (giờ Việt Nam)
          </p>
        )}
      </div>
      <Button variant="outline" type="button" disabled={busy} onClick={() => onOpenCampaign?.(programId, kind)}>Mở cấu hình chương trình</Button>
    </div>}
    <div className="grid items-start gap-4 @3xl:grid-cols-[3fr_2fr]">
      <fieldset disabled={readOnly || busy} className="min-w-0">
        {programId ? kind === "sale" && <Input id="fare-regular-price" label="Giá gốc mỗi ghế (VNĐ)" inputMode="numeric"
          pattern="0|[1-9][0-9]{0,13}" value={basePrice} required onChange={event => setBasePrice(event.target.value)} />
          : kind === "sale" ? <SaleFields value={draft} onChange={setDraft} basePrice={basePrice} onBasePriceChange={setBasePrice} />
            : <GroupFields value={draft} onChange={setDraft} />}
        {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      </fieldset>
      <FareSummary kind={kind} regular={basePrice} draft={draft} originalSale={originalSale} />
    </div>

    {kind === "sale" && (
      <div className="space-y-4">
        <section aria-label="Ưu đãi giảm theo số ghế" className="space-y-2.5 rounded-[8px] border border-[#D8E2EF] bg-white p-3.5 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-[#263449]">Ưu đãi giảm theo số ghế</h3>
              {groupCampaign && <OfferStatusPill status={groupCampaign.status} />}
            </div>
            {groupProgramId && (
              <Button variant="outline" size="sm" type="button" disabled={busy} onClick={() => onOpenCampaign?.(groupProgramId, "group")}>
                Mở cấu hình nhóm
              </Button>
            )}
          </div>
          {groupCampaign ? (
            <p className="text-sm font-semibold text-[#1A4280]">
              {groupCampaign.name} (#{groupProgramId})
            </p>
          ) : groupTiers.length > 0 ? (
            <p className="text-xs text-[#3D4E66]">Thiết lập riêng trên tuyến</p>
          ) : null}
          {groupWindow?.starts_at && groupWindow?.ends_at && (
            <p className="text-xs tabular-nums text-[#3D4E66]">
              {formatVietnamDate(groupWindow.starts_at)} – {formatVietnamDate(groupWindow.ends_at)} (giờ Việt Nam)
            </p>
          )}
          {groupTiers.length > 0 ? (
            <ul className="divide-y divide-[#E8EEF8] rounded-[6px] border border-[#E8EEF8] bg-[#F7FAFE]/60 text-sm">
              {groupTiers.map(tier => {
                const calculated = validRegular
                  ? groupFare(referenceSeatPrice, tier.min_seats, [tier])
                  : null;
                const perSeat = calculated
                  ? (BigInt(calculated.total) / BigInt(tier.min_seats)).toString()
                  : null;
                return (
                  <li key={tier.min_seats} className="flex flex-wrap items-baseline justify-between gap-2 px-3 py-2">
                    <span className="font-medium text-[#263449]">
                      Từ {tier.min_seats} ghế · <span className="text-[#186734]">giảm {tier.percent}%</span>
                    </span>
                    {calculated && perSeat && (
                      <span className="text-xs tabular-nums text-[#3D4E66]">
                        {formatVnd(perSeat)}/ghế · Tổng {tier.min_seats} ghế:{" "}
                        <strong className="text-[#263449]">{formatVnd(calculated.total.toString())}</strong>
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-xs text-[#3D4E66]">Tuyến này chưa áp dụng ưu đãi giảm theo số ghế.</p>
          )}
        </section>

        <section aria-label="Voucher áp dụng cho tuyến" className="space-y-2.5 rounded-[8px] border border-[#D8E2EF] bg-white p-3.5 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#263449]">Voucher có thể áp dụng</h3>
            <span className="text-xs font-medium text-[#3D4E66]">{vouchers.length} mã</span>
          </div>
          {vouchers.length === 0 ? (
            <p className="text-xs text-[#3D4E66]">Chưa có voucher nào áp dụng cho tuyến này.</p>
          ) : (
            <ul className="divide-y divide-[#E8EEF8] rounded-[6px] border border-[#E8EEF8] text-sm">
              {vouchers.map(voucher => (
                <TripVoucherRow key={voucher.voucher_id} voucher={voucher} busy={busy} onOpenVoucher={onOpenVoucher} />
              ))}
            </ul>
          )}
        </section>
      </div>
    )}

    <div className="flex justify-end gap-2 border-t pt-4">
      <Button variant="outline" type="button" disabled={busy} onClick={onClose}>{readOnly ? "Đóng" : "Hủy"}</Button>
      {!readOnly && (!programId || kind === "sale") && <Button variant="brand" type="submit" isLoading={busy}>{programId ? "Lưu giá gốc" : "Lưu khuyến mãi"}</Button>}
    </div>
  </form>;
}

function TripVoucherRow({ voucher, busy, onOpenVoucher }: {
  voucher: TripApplicableVoucher;
  busy: boolean;
  onOpenVoucher?: (id: number, code: string) => void;
}) {
  const discountLabel = voucher.kind === "percent" ? `Giảm ${voucher.value}%` : `Giảm ${formatVnd(voucher.value)}`;
  const minLabel = voucher.minimum !== "0" ? ` · đơn từ ${formatVnd(voucher.minimum)}` : "";
  return (
    <li className="flex flex-wrap items-start justify-between gap-2 bg-white px-3 py-2.5 odd:bg-[#F7FAFE]/55">
      <div className="min-w-0 space-y-0.5">
        <div className="flex flex-wrap items-center gap-2">
          {onOpenVoucher ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => onOpenVoucher(voucher.voucher_id, voucher.code)}
              className="cursor-pointer rounded-sm font-semibold text-[#2458A6] underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2458A6]"
            >
              {voucher.code}
            </button>
          ) : (
            <span className="font-semibold text-[#1A4280]">{voucher.code}</span>
          )}
          <span className="rounded-[5px] bg-[#E8EEF8] px-1.5 py-0.5 text-xs font-medium text-[#1A4280]">
            {voucher.all_trips ? "Tất cả tuyến" : "Riêng tuyến này"}
          </span>
        </div>
        <p className="text-xs text-[#3D4E66]">
          {discountLabel}{minLabel} · Đã dùng {voucher.paid_count}/{voucher.usage_limit} · Đang giữ {voucher.held_count}
        </p>
        {(voucher.starts_at || voucher.ends_at) && (
          <p className="text-xs tabular-nums text-[#3D4E66]">
            {voucher.starts_at ? `Từ ${formatVietnamDate(voucher.starts_at)}` : ""}{voucher.starts_at && voucher.ends_at ? " – " : ""}{voucher.ends_at ? `${voucher.starts_at ? "" : "Đến "}${formatVietnamDate(voucher.ends_at)}` : ""}
          </p>
        )}
      </div>
      <OfferStatusPill status={voucher.status} />
    </li>
  );
}

function FareSummary({ kind, regular, draft, originalSale }: { kind: Kind; regular: string; draft: FarePolicyDraft; originalSale: FarePolicy["sale"] }) {
  const [now] = useState(Date.now);
  const validRegular = /^\d{1,14}$/.test(regular);
  const terms = draft.saleEnabled ? fareSaleValue(draft) : null;
  const sale = validRegular && terms ? routeSalePrice(regular, terms) : null;
  const { starts_at, ends_at } = fareSaleInstants(draft, originalSale);
  const starts = Date.parse(starts_at);
  const ends = Date.parse(ends_at);
  const active = sale && starts <= now && now < ends;
  const price = sale && (kind === "sale" || active) ? sale : regular;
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
