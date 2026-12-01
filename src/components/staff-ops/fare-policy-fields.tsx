"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { formatVnd } from "@/lib/catalog-client";
import { groupFare } from "@/lib/group-fare";
import { fromVietnamLocalInput, toVietnamLocalInput } from "@/lib/staff-ops-client";
import { farePolicyWriteSchema, type FarePolicy } from "@/schemas/fare";

export type FarePolicyDraft = {
  saleEnabled: boolean; price: string; starts: string; ends: string;
  groupEnabled: boolean; tiers: { key: number; min: string; percent: string }[];
};

export function farePolicyDraft(policy?: FarePolicy): FarePolicyDraft {
  return {
    saleEnabled: !!policy?.sale,
    price: policy?.sale?.price ?? "",
    starts: policy?.sale ? toVietnamLocalInput(policy.sale.starts_at) : "",
    ends: policy?.sale ? toVietnamLocalInput(policy.sale.ends_at) : "",
    groupEnabled: !!policy?.tiers.length,
    tiers: policy?.tiers.map((tier, key) => ({ key, min: String(tier.min_seats), percent: String(tier.percent) })) ?? [],
  };
}

export function parseFarePolicyDraft(draft: FarePolicyDraft): FarePolicy | null {
  const { saleEnabled, price, starts, ends, groupEnabled, tiers } = draft;
  if (!saleEnabled && !groupEnabled) return null;
  if (saleEnabled && (!price || !starts || !ends)) throw new Error("Nhập đầy đủ giá ưu đãi, giờ bắt đầu và giờ kết thúc.");
  if (groupEnabled && !tiers.some(tier => Number(tier.min) === 2)) throw new Error("Thêm bậc giảm từ 2 ghế trước khi lưu.");
  const parsed = farePolicyWriteSchema.safeParse({
    sale: saleEnabled ? { price, starts_at: fromVietnamLocalInput(starts), ends_at: fromVietnamLocalInput(ends) } : null,
    tiers: groupEnabled ? tiers.map(tier => ({ min_seats: Number(tier.min), percent: Number(tier.percent) }))
      .sort((a, b) => a.min_seats - b.min_seats) : [],
  });
  if (!parsed.success) throw new Error("Kiểm tra thời hạn ưu đãi và các bậc giảm. Phần trăm phải tăng theo số ghế.");
  return parsed.data;
}

export function FarePolicyFields({ value, basePrice, priceOverride, onRegularPriceChange, onChange }: {
  value: FarePolicyDraft; basePrice: string; priceOverride: string | null;
  onRegularPriceChange: (value: string | null) => void; onChange: (value: FarePolicyDraft) => void;
}) {
  const [now] = useState(Date.now);
  const regular = priceOverride ?? basePrice;
  const validRegular = /^\d+$/.test(regular);
  const validSale = /^[1-9][0-9]{0,12}$/.test(value.price);
  const invalidPrice = validRegular && validSale && BigInt(value.price) >= BigInt(regular);
  const starts = Date.parse(value.starts + "+07:00");
  const ends = Date.parse(value.ends + "+07:00");
  const validWindow = starts < ends;
  const saleStatus = !value.saleEnabled ? "Tắt" : !validSale || invalidPrice || !validWindow ? "Chưa hoàn tất"
    : now < starts ? "Chưa bắt đầu" : now >= ends ? "Đã kết thúc" : "Đang áp dụng";
  const previewPrice = value.saleEnabled && validSale && !invalidPrice && validWindow ? value.price : regular;
  const firstTier = value.tiers.find(tier => Number(tier.min) === 2);
  const checkStyle = "flex min-h-11 items-center gap-2 text-sm font-semibold";
  const key = Math.max(-1, ...value.tiers.map(tier => tier.key)) + 1;

  return <div className="space-y-5">
    <fieldset className="space-y-3 rounded-lg border border-neutral-200 p-4">
      <legend className="px-1 text-base font-bold">Giá chuyến</legend>
      <label className={checkStyle}>
        <input type="checkbox" checked={priceOverride === null} className="size-4 accent-forest-dark"
          onChange={event => onRegularPriceChange(event.target.checked ? null : basePrice)} />
        Dùng giá cơ sở tuyến ({formatVnd(basePrice)})
      </label>
      <Input id="fare-regular-price" label="Giá gốc mỗi ghế (VNĐ)" inputMode="numeric" pattern="0|[1-9][0-9]{0,13}"
        value={regular} readOnly={priceOverride === null} required={priceOverride !== null}
        onChange={event => onRegularPriceChange(event.target.value)} />
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-200 pt-1">
        <label className={checkStyle}>
          <input type="checkbox" checked={value.saleEnabled} className="size-4 accent-forest-dark"
            onChange={event => onChange({ ...value, saleEnabled: event.target.checked })} />
          Bật giá ưu đãi
        </label>
        <span className="rounded bg-neutral-100 px-2 py-1 text-xs font-semibold text-neutral-700">{saleStatus}</span>
      </div>
      {value.saleEnabled && <>
        <Input id="fare-sale-price" label="Giá ưu đãi mỗi ghế (VNĐ)" inputMode="numeric" pattern="[1-9][0-9]{0,12}"
          value={value.price} required onChange={event => onChange({ ...value, price: event.target.value })}
          error={invalidPrice ? "Giá ưu đãi phải thấp hơn giá gốc." : undefined} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Input id="fare-starts" label="Bắt đầu (giờ Việt Nam)" type="datetime-local" required value={value.starts}
            onChange={event => onChange({ ...value, starts: event.target.value })} />
          <Input id="fare-ends" label="Kết thúc (giờ Việt Nam)" type="datetime-local" required value={value.ends}
            onChange={event => onChange({ ...value, ends: event.target.value })}
            error={value.starts && value.ends && !validWindow ? "Giờ kết thúc phải sau giờ bắt đầu." : undefined} />
        </div>
      </>}
      {validRegular && <div className="rounded bg-green-50 px-3 py-3 text-sm">
        <p className="font-semibold text-forest-dark">{previewPrice === regular ? "Giá khách sẽ thấy" : "Khi ưu đãi có hiệu lực"}</p>
        <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
          {previewPrice !== regular && <del className="text-neutral-600">{formatVnd(regular)}</del>}
          <strong className="text-lg text-forest-dark">{formatVnd(previewPrice)}</strong><span>/ ghế</span>
        </p>
      </div>}
    </fieldset>
    <fieldset className="space-y-3 rounded-lg border border-neutral-200 p-4">
      <legend className="px-1 text-base font-bold">Giảm khi mua nhiều ghế</legend>
      <label className={checkStyle}>
        <input type="checkbox" checked={value.groupEnabled} className="size-4 accent-forest-dark"
          onChange={event => onChange({ ...value, groupEnabled: event.target.checked,
            tiers: event.target.checked && !value.tiers.length ? [{ key, min: "2", percent: "" }] : value.tiers })} />
        Bật giảm từ 2 ghế
      </label>
      {!value.groupEnabled && <p className="text-sm text-neutral-600">Chưa có bậc giảm.</p>}
      {value.groupEnabled && <>
        <p className="text-sm text-neutral-600">Ví dụ tính trên giá bán mỗi ghế, trước voucher. Mỗi đơn áp dụng một bậc cao nhất đủ điều kiện.</p>
        {!firstTier && <div className="text-sm text-amber-900">
          <p>Chưa có bậc 2 ghế. Nhập mức giảm cho bậc này trước khi lưu thay đổi ưu đãi.</p>
          <button type="button" className="min-h-11 font-semibold underline disabled:opacity-50" disabled={value.tiers.length >= 10}
            onClick={() => onChange({ ...value, tiers: [{ key, min: "2", percent: "" }, ...value.tiers] })}>Bổ sung bậc 2 ghế</button>
        </div>}
        {value.tiers.map(tier => {
          const min = Number(tier.min);
          const percent = Number(tier.percent);
          const estimate = /^\d+$/.test(previewPrice) && Number.isInteger(min) && min >= 2 && min <= 50 && Number.isInteger(percent) && percent >= 1 && percent <= 99
            ? groupFare(previewPrice, min, [{ min_seats: min, percent }]).total : null;
          return <div key={tier.key} className="space-y-1 border-t border-neutral-200 pt-3">
            <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
              <Input id={`fare-tier-${tier.key}-min`} label="Từ số ghế" type="number" min={firstTier && firstTier !== tier ? 3 : 2} max={50} required value={tier.min}
                readOnly={tier === firstTier}
                onChange={event => onChange({ ...value, tiers: value.tiers.map(row => row === tier ? { ...row, min: event.target.value } : row) })} />
              <Input id={`fare-tier-${tier.key}-percent`} label="Giảm (%)" type="number" min={1} max={99} required value={tier.percent}
                onChange={event => onChange({ ...value, tiers: value.tiers.map(row => row === tier ? { ...row, percent: event.target.value } : row) })} />
              {tier !== firstTier && <button type="button" aria-label={`Xóa bậc từ ${tier.min || "chưa nhập"} ghế`}
                className="col-span-2 min-h-11 justify-self-start rounded border border-neutral-300 px-3 text-sm sm:col-span-1"
                onClick={() => onChange({ ...value, tiers: value.tiers.filter(row => row !== tier) })}>Xóa</button>}
            </div>
            {estimate !== null && <p className="text-sm font-semibold text-forest-dark">Còn {formatVnd(String(estimate))} cho {min} ghế</p>}
          </div>;
        })}
        {value.tiers.length < 10 && <button type="button" className="min-h-11 rounded border border-neutral-300 px-3 text-sm font-semibold"
          onClick={() => onChange({ ...value, tiers: [...value.tiers, { key, min: "", percent: "" }] })}>Thêm bậc giảm</button>}
      </>}
    </fieldset>
  </div>;
}
