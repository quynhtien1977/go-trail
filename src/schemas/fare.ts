import { z } from "zod";

const instant = z.iso.datetime({ offset: true });
export const maxVietQrAmount = BigInt(9_999_999_999_999);
const vnd = z.string().regex(/^(0|[1-9]\d{0,12})$/);
const positiveVnd = z.string().regex(/^[1-9]\d{0,12}$/);
export const voucherCodeSchema = z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,24}$/);
const id = z.number().int().positive().max(2147483647);

const saleWindow = { starts_at: instant, ends_at: instant };
const fareSaleSchema = z.union([
  z.strictObject({ ...saleWindow, price: positiveVnd }),
  z.strictObject({ ...saleWindow, percent: z.number().int().min(1).max(99) }),
]).refine(sale => Date.parse(sale.starts_at) < Date.parse(sale.ends_at));
export type FareSale = z.infer<typeof fareSaleSchema>;

const tierWindowSchema = z.strictObject({ starts_at: instant.nullable(), ends_at: instant.nullable() })
  .refine(({ starts_at, ends_at }) => !starts_at || !ends_at || Date.parse(starts_at) < Date.parse(ends_at));
export type FareWindow = z.infer<typeof tierWindowSchema>;

export const farePolicySchema = z.strictObject({
  sale: fareSaleSchema.nullable(),
  tiers: z.array(z.strictObject({
    min_seats: z.number().int().min(2).max(50),
    percent: z.number().int().min(1).max(99),
  })).max(10).refine(tiers => tiers.every((tier, index) => !index ||
    tier.min_seats > tiers[index - 1].min_seats && tier.percent > tiers[index - 1].percent)),
  tier_window: tierWindowSchema.optional(),
}).refine(policy => policy.tier_window === undefined || policy.tiers.length > 0);
export type FarePolicy = z.infer<typeof farePolicySchema>;
export type FareTier = FarePolicy["tiers"][number];
export const farePolicyWriteSchema = farePolicySchema.refine(policy => !policy.tiers.length || policy.tiers[0].min_seats === 2);

const voucherFields = z.strictObject({
  code: voucherCodeSchema, kind: z.enum(["percent", "fixed"]), value: positiveVnd, minimum: vnd,
  starts_at: instant.nullable(), ends_at: instant.nullable(), usage_limit: z.number().int().min(1).max(999999),
  trip_ids: z.array(id).max(100).refine(ids => new Set(ids).size === ids.length), paused: z.boolean(),
});
function validVoucherTerms(v: Pick<z.infer<typeof voucherFields>, "kind" | "value" | "starts_at" | "ends_at">) {
  return (v.kind !== "percent" || Number(v.value) < 100)
    && (!v.starts_at || !v.ends_at || Date.parse(v.starts_at) < Date.parse(v.ends_at));
}
export const voucherWriteSchema = voucherFields.refine(validVoucherTerms);
export const voucherEditSchema = voucherFields.partial({ paused: true }).refine(validVoucherTerms);
export type VoucherWrite = z.infer<typeof voucherWriteSchema>;
export type VoucherDto = VoucherWrite & { voucher_id: number; paid_count: number; held_count: number };

export const fareQuoteInputSchema = z.strictObject({
  seat_count: z.number().int().min(1).max(50), voucher_code: voucherCodeSchema.optional(),
});
export const quoteKeySchema = z.string().regex(/^[a-f0-9]{64}$/);
const amount = z.string().regex(/^(0|[1-9]\d{0,15})$/);
export const fareBreakdownSchema = z.strictObject({
  seat_count: fareQuoteInputSchema.shape.seat_count, original_unit_price: amount, sale_unit_price: amount,
  original_subtotal: amount, departure_discount: amount, group_discount: amount, voucher_discount: amount,
  voucher_code: voucherCodeSchema.nullable(), group_percent: z.number().int().min(0).max(99),
  total_amount: amount, savings_amount: amount,
});
export type FareBreakdown = z.infer<typeof fareBreakdownSchema>;
export type FareQuote = {
  fare: FareBreakdown;
  quote_key: string;
  next_tier: { min_seats: number; percent: number; total_amount: string } | null;
};
