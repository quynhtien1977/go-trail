import { z } from "zod";
import { farePolicySchema, type FarePolicy } from "./fare";
import type { Page } from "./catalog";

export const promotionTypes = ["sale", "group", "voucher"] as const;
export const promotionStatuses = ["upcoming", "active", "expired", "paused", "exhausted", "unavailable"] as const;
export type PromotionType = typeof promotionTypes[number];
export type PromotionStatus = typeof promotionStatuses[number];
export const promotionOrigins = ["campaign", "trip", "voucher"] as const;
export type PromotionOrigin = typeof promotionOrigins[number];
export type CampaignKind = Exclude<PromotionType, "voucher">;

export const promotionQuerySchema = z.object({
  q: z.string().trim().max(100).default(""),
  type: z.enum([...promotionTypes, ""]).default(""),
  status: z.enum([...promotionStatuses, ""]).default(""),
  page: z.coerce.number().int().positive().max(10000).default(1),
  pageSize: z.coerce.number().int().positive().max(50).default(20),
});
export type PromotionQuery = z.output<typeof promotionQuerySchema>;
export type PromotionRow = {
  id: number;
  source: PromotionOrigin;
  type: PromotionType;
  title: string;
  detail: string;
  scope: string;
  status: PromotionStatus;
  period: string;
  starts_at: string | null;
  ends_at: string | null;
  editable: boolean;
};

const fareTiers = farePolicySchema.shape.tiers.refine(tiers => !tiers.length || tiers[0].min_seats === 2);
const tierWindow = farePolicySchema.shape.tier_window.unwrap().nullish();

export const tripPromotionPatchSchema = z.strictObject({
  base_price: z.string().regex(/^(0|[1-9]\d{0,13})$/).optional(),
  fare_sale: farePolicySchema.shape.sale.optional(),
  fare_tiers: fareTiers.optional(),
  fare_tier_window: tierWindow,
}).refine(input => Object.values(input).some(value => value !== undefined));
export type TripPromotionPatch = z.input<typeof tripPromotionPatchSchema>;
export const maxPromotionTrips = 100;
const tripIds = z.array(z.number().int().positive().max(2147483647)).min(1).max(maxPromotionTrips)
  .refine(ids => new Set(ids).size === ids.length);
const programName = z.string().trim().min(1).max(160).optional();
export const bulkTripPromotionSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("sale"), name: programName, trip_ids: tripIds, fare_sale: farePolicySchema.shape.sale.unwrap() }),
  z.strictObject({ kind: z.literal("group"), name: programName, trip_ids: tripIds, fare_tiers: fareTiers.refine(tiers => tiers.length > 0),
    fare_tier_window: tierWindow }),
]);
export type BulkTripPromotionInput = z.input<typeof bulkTripPromotionSchema>;
export type TripCampaignMeta = {
  campaign_id: number;
  name: string;
  status: Extract<PromotionStatus, "active" | "upcoming">;
  starts_at: string | null;
  ends_at: string | null;
};

export type TripApplicableVoucher = {
  voucher_id: number;
  code: string;
  kind: "percent" | "fixed";
  value: string;
  minimum: string;
  all_trips: boolean;
  status: Exclude<PromotionStatus, "unavailable">;
  paid_count: number;
  held_count: number;
  usage_limit: number;
  starts_at: string | null;
  ends_at: string | null;
};

export type TripPromotionDto = {
  trip_id: number;
  name: string;
  is_active: boolean;
  base_price: string;
  fare_policy?: FarePolicy;
  campaign_ids?: Partial<Record<CampaignKind, number>>;
  campaigns?: Partial<Record<CampaignKind, TripCampaignMeta>>;
  vouchers?: TripApplicableVoucher[];
};

export const promotionDetailQuerySchema = z.object({
  source: z.enum(promotionOrigins),
  type: z.enum(promotionTypes),
  id: z.coerce.number().int().positive().max(2147483647),
  tab: z.enum(["trips", "invoices", "configuration"]),
  page: promotionQuerySchema.shape.page,
}).refine(({ source, type, tab }) =>
  (source === "voucher") === (type === "voucher") && (tab !== "configuration" || source === "campaign"));
export type PromotionDetailQuery = z.output<typeof promotionDetailQuerySchema>;

export type PromotionTrip = {
  trip_id: number;
  name: string;
  is_active: boolean;
  base_price?: string;
  sale_price?: string | null;
  group_tiers?: FarePolicy["tiers"];
};
export type PromotionInvoice = {
  invoice_id: number;
  trip_name: string;
  created_at: string;
  status: "Pending" | "Paid" | "Expired" | "Cancelled";
  total_amount: string;
  discount_amount: string | null;
};
export type PromotionCampaignDto = {
  campaign_id: number;
  kind: CampaignKind;
  name: string;
  policy: FarePolicy;
  trips: PromotionTrip[];
};
export type PromotionDetail =
  | { tab: "trips"; items: Page<PromotionTrip>; all_trips: boolean }
  | { tab: "invoices"; items: Page<PromotionInvoice>; recorded: boolean }
  | { tab: "configuration"; campaign: PromotionCampaignDto };
