"use client";

import { Input } from "@/components/ui/input";
import { routeSalePrice } from "@/lib/route-sale-price";
import { toVietnamLocalInput } from "@/lib/staff-ops-client";
import { farePolicyWriteSchema, type FarePolicy } from "@/schemas/fare";

export type FarePolicyDraft = {
  saleEnabled: boolean; saleMode: "price" | "percent"; price: string; percent: string; starts: string; ends: string;
  groupEnabled: boolean; groupStarts: string; groupEnds: string;
  tiers: { key: number; min: string; percent: string }[];
};

export function farePolicyDraft(policy?: FarePolicy): FarePolicyDraft {
  const sale = policy?.sale;
  return {
    saleEnabled: !!sale,
    saleMode: sale && "percent" in sale ? "percent" : "price",
    price: sale && "price" in sale ? sale.price : "",
    percent: sale && "percent" in sale ? String(sale.percent) : "",
    starts: policy?.sale ? toVietnamLocalInput(policy.sale.starts_at) : "",
    ends: policy?.sale ? toVietnamLocalInput(policy.sale.ends_at) : "",
    groupEnabled: !!policy?.tiers.length,
    groupStarts: policy?.tier_window?.starts_at ? toVietnamLocalInput(policy.tier_window.starts_at) : "",
    groupEnds: policy?.tier_window?.ends_at ? toVietnamLocalInput(policy.tier_window.ends_at) : "",
    tiers: policy?.tiers.map((tier, key) => ({ key, min: String(tier.min_seats), percent: String(tier.percent) })) ?? [],
  };
}

export function fareSaleValue(draft: FarePolicyDraft) {
  if (draft.saleMode === "percent") return /^[1-9]\d?$/.test(draft.percent) ? { percent: Number(draft.percent) } : null;
  return /^[1-9]\d{0,12}$/.test(draft.price) ? { price: draft.price } : null;
}

function promotionInstant(value: string, stored?: string | null) {
  if (stored && toVietnamLocalInput(stored) === value) return stored;
  const time = Date.parse(value + "+07:00");
  return Number.isFinite(time) ? new Date(time).toISOString() : "";
}

export function fareSaleInstants(draft: FarePolicyDraft, original?: FarePolicy["sale"]) {
  return { starts_at: promotionInstant(draft.starts, original?.starts_at), ends_at: promotionInstant(draft.ends, original?.ends_at) };
}

export function parseFarePolicyDraft(draft: FarePolicyDraft, kind: "sale" | "group", original?: FarePolicy): FarePolicy | null {
  const { starts, ends, tiers } = draft;
  const saleEnabled = kind === "sale" && draft.saleEnabled;
  const groupEnabled = kind === "group" && draft.groupEnabled;
  if (!saleEnabled && !groupEnabled) return null;
  const sale = saleEnabled ? fareSaleValue(draft) : null;
  if (saleEnabled && (!sale || !starts || !ends)) throw new Error("Kiểm tra mức giảm, giờ bắt đầu và giờ kết thúc.");
  if (groupEnabled && !tiers.some(tier => Number(tier.min) === 2)) throw new Error("Thêm bậc giảm từ 2 ghế trước khi lưu.");
  const groupWindow = groupEnabled && (draft.groupStarts || draft.groupEnds)
    ? { starts_at: draft.groupStarts ? promotionInstant(draft.groupStarts, original?.tier_window?.starts_at) : null,
      ends_at: draft.groupEnds ? promotionInstant(draft.groupEnds, original?.tier_window?.ends_at) : null } : undefined;
  const parsed = farePolicyWriteSchema.safeParse({
    sale: sale ? { ...sale, ...fareSaleInstants(draft, original?.sale) } : null,
    tiers: groupEnabled ? tiers.map(tier => ({ min_seats: Number(tier.min), percent: Number(tier.percent) }))
      .sort((a, b) => a.min_seats - b.min_seats) : [],
    tier_window: groupWindow,
  });
  if (!parsed.success) throw new Error("Kiểm tra thời hạn ưu đãi và các bậc giảm. Phần trăm phải tăng theo số ghế.");
  return parsed.data;
}

type PolicyProps = { value: FarePolicyDraft; onChange: (value: FarePolicyDraft) => void };
const checkStyle = "flex min-h-11 items-center gap-2 text-sm font-semibold";

function PromotionWindowFields({ prefix, starts, ends, setStarts, setEnds, required }: {
  prefix: string; starts: string; ends: string; setStarts: (value: string) => void;
  setEnds: (value: string) => void; required?: boolean;
}) {
  return <fieldset className="@container space-y-2">
    <legend className="text-sm font-semibold">Thời gian áp dụng (giờ Việt Nam)</legend>
    <div className="grid gap-3 @lg:grid-cols-2">
      <Input id={`${prefix}-starts`} label="Bắt đầu" type="datetime-local" lang="vi-VN" required={required} value={starts}
        onChange={event => setStarts(event.target.value)} />
      <Input id={`${prefix}-ends`} label="Kết thúc" type="datetime-local" lang="vi-VN" required={required} value={ends}
        onChange={event => setEnds(event.target.value)}
        error={starts && ends && ends <= starts ? "Giờ kết thúc phải sau giờ bắt đầu." : undefined} />
    </div>
    {!required && <p className="text-xs text-[#3D4E66]">Để trống cả hai mốc để áp dụng liên tục.</p>}
  </fieldset>;
}

export function SaleFields({ value, basePrice, onBasePriceChange, onChange, bulk = false }: PolicyProps & {
  basePrice: string; onBasePriceChange?: (value: string) => void; bulk?: boolean;
}) {
  const sale = fareSaleValue(value);
  const invalidPrice = /^\d+$/.test(basePrice) && sale !== null && routeSalePrice(basePrice, sale) === null;
  return (
    <fieldset className="space-y-3 rounded-lg border border-neutral-200 p-4">
      <legend className="px-1 text-base font-bold">Giá tuyến</legend>
      {!bulk && <Input id="fare-regular-price" label="Giá gốc mỗi ghế (VNĐ)" inputMode="numeric" pattern="0|[1-9][0-9]{0,13}"
        value={basePrice} required onChange={event => onBasePriceChange?.(event.target.value)} />}
      {!bulk && <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-200 pt-1">
        <label className={checkStyle}>
          <input type="checkbox" checked={value.saleEnabled} className="size-4 accent-forest-dark"
            onChange={event => onChange({ ...value, saleEnabled: event.target.checked })} />
          Bật giá ưu đãi
        </label>
      </div>}
      {value.saleEnabled && <>
        <PromotionWindowFields prefix="fare" starts={value.starts} ends={value.ends} required
          setStarts={starts => onChange({ ...value, starts })} setEnds={ends => onChange({ ...value, ends })} />
        <fieldset className="flex flex-wrap gap-x-5">
          <legend className="text-sm font-semibold">Cách giảm giá</legend>
          {(["price", "percent"] as const).map(mode => <label key={mode} className={checkStyle}>
            <input type="radio" name="fare-sale-mode" value={mode} checked={value.saleMode === mode} className="size-4 accent-forest-dark"
              onChange={() => onChange({ ...value, saleMode: mode })} />
            {mode === "price" ? "Đặt giá ưu đãi" : "Giảm theo phần trăm"}
          </label>)}
        </fieldset>
        {value.saleMode === "price" ? <Input id="fare-sale-price" label="Giá ưu đãi mỗi ghế (VNĐ)" inputMode="numeric" pattern="[1-9][0-9]{0,12}"
          value={value.price} required onChange={event => onChange({ ...value, price: event.target.value })}
          error={invalidPrice ? "Giá ưu đãi phải thấp hơn giá gốc." : undefined} /> :
          <Input id="fare-sale-percent" label="Mức giảm (%)" type="number" min={1} max={99} step={1}
            value={value.percent} required onChange={event => onChange({ ...value, percent: event.target.value })}
            helperText="Làm tròn xuống số tiền giảm trên mỗi ghế."
            error={invalidPrice ? "Mức giảm cần giảm ít nhất 1 đ so với giá gốc." : undefined} />}
      </>}
    </fieldset>
  );
}

export function GroupFields({ value, onChange, bulk = false }: PolicyProps & { bulk?: boolean }) {
  const firstTier = value.tiers.find(tier => Number(tier.min) === 2);
  const key = Math.max(-1, ...value.tiers.map(tier => tier.key)) + 1;
  return (
    <fieldset className="space-y-3 rounded-lg border border-neutral-200 p-4">
      <legend className="px-1 text-base font-bold">Giảm khi mua nhiều ghế</legend>
      {!bulk && <label className={checkStyle}>
        <input type="checkbox" checked={value.groupEnabled} className="size-4 accent-forest-dark"
          onChange={event => onChange({ ...value, groupEnabled: event.target.checked,
            tiers: event.target.checked && !value.tiers.length ? [{ key, min: "2", percent: "" }] : value.tiers })} />
        Bật giảm từ 2 ghế
      </label>}
      {!value.groupEnabled && <p className="text-sm text-neutral-600">Chưa có bậc giảm.</p>}
      {value.groupEnabled && <>
        <PromotionWindowFields prefix="fare-group" starts={value.groupStarts} ends={value.groupEnds}
          setStarts={groupStarts => onChange({ ...value, groupStarts })} setEnds={groupEnds => onChange({ ...value, groupEnds })} />
        <p className="text-sm text-neutral-600">Ví dụ tính trên giá bán mỗi ghế, trước voucher. Mỗi đơn áp dụng một bậc cao nhất đủ điều kiện.</p>
        {!firstTier && <div className="text-sm text-amber-900">
          <p>Chưa có bậc 2 ghế. Nhập mức giảm cho bậc này trước khi lưu thay đổi ưu đãi.</p>
          <button type="button" className="min-h-11 font-semibold underline disabled:opacity-50" disabled={value.tiers.length >= 10}
            onClick={() => onChange({ ...value, tiers: [{ key, min: "2", percent: "" }, ...value.tiers] })}>Bổ sung bậc 2 ghế</button>
        </div>}
        {value.tiers.map(tier => {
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
          </div>;
        })}
        {value.tiers.length < 10 && <button type="button" className="min-h-11 rounded border border-neutral-300 px-3 text-sm font-semibold"
          onClick={() => onChange({ ...value, tiers: [...value.tiers, { key, min: "", percent: "" }] })}>Thêm bậc giảm</button>}
      </>}
    </fieldset>
  );
}
