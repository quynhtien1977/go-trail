import { z } from "zod";
import { farePolicySchema, type FarePolicy } from "./fare";

export const promotionTypes = ["sale", "group", "voucher"] as const;
export const promotionStatuses = ["upcoming", "active", "expired", "paused", "exhausted", "unavailable"] as const;
export type PromotionType = typeof promotionTypes[number];
export type PromotionStatus = typeof promotionStatuses[number];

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
  type: PromotionType;
  title: string;
  detail: string;
  scope: string;
  status: PromotionStatus;
  period: string;
  editable: boolean;
};

export const tripPromotionPatchSchema = z.strictObject({
  base_price: z.string().regex(/^(0|[1-9]\d{0,13})$/).optional(),
  fare_sale: farePolicySchema.shape.sale.optional(),
  fare_tiers: farePolicySchema.shape.tiers.refine(tiers => !tiers.length || tiers[0].min_seats === 2).optional(),
}).refine(input => Object.values(input).some(value => value !== undefined));
export type TripPromotionPatch = z.input<typeof tripPromotionPatchSchema>;
export type TripPromotionDto = {
  trip_id: number;
  name: string;
  is_active: boolean;
  base_price: string;
  fare_policy?: FarePolicy;
};
