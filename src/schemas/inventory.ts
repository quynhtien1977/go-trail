import { z } from "zod";
import type { Page } from "./catalog";
import { exportIds, importRowLimit } from "./data-transfer";
import { vndAmount } from "./expense";
import { supplyImageUrl } from "./storage-image";

export const supplyCategories = ["Food", "Drink", "Gear", "Medical"] as const;
export type SupplyCategory = (typeof supplyCategories)[number];

const id = z.number().int().positive().max(2147483647);
const idempotencyKey = z.string().trim().regex(/^[A-Za-z0-9_-]{16,64}$/);

export const createSupplyItemSchema = z.strictObject({
  low_stock_threshold: z.number().int().min(0).max(2147483647).nullish(),
  unit_price: vndAmount.nullish(),
  name: z.string().trim().min(1).max(100),
  category: z.enum(supplyCategories),
  unit: z.string().trim().min(1).max(50),
  image_url: supplyImageUrl,
});

export const updateSupplyItemSchema = z.strictObject({
  low_stock_threshold: z.number().int().min(0).max(2147483647).nullish(),
  unit_price: vndAmount.nullish(),
  name: z.string().trim().min(1).max(100).optional(),
  category: z.enum(supplyCategories).optional(),
  unit: z.string().trim().min(1).max(50).optional(),
  image_url: supplyImageUrl,
  is_active: z.boolean().optional(),
}).refine((value) => Object.values(value).some((v) => v !== undefined));

const quantityFields = z.strictObject({
  item_id: id,
  quantity: z.number().int().positive().max(1_000_000),
  idempotency_key: idempotencyKey,
  note: z.string().trim().max(500).nullish(),
});

export const receiveSupplySchema = quantityFields.extend({ unit_cost: vndAmount.nullish() }).refine(data =>
  data.unit_cost == null || (vndAmount.safeParse(data.unit_cost).success && Number.isInteger(data.quantity) &&
    BigInt(data.unit_cost) * BigInt(data.quantity) <= BigInt("99999999999999")));

export const movementSchema = quantityFields.extend({
  recipient_staff_id: id,
  note: z.string().trim().min(1).max(500),
});

const pageField = (max: number, fallback: number) =>
  z.union([
    z.number().int().min(1).max(max),
    z.string().regex(/^[1-9]\d{0,4}$/).transform(Number),
  ]).default(fallback).pipe(z.number().int().min(1).max(max));

export const supplyItemQuerySchema = z.strictObject({
  page: pageField(10000, 1),
  pageSize: pageField(50, 20),
  category: z.enum(supplyCategories).optional(),
  is_active: z.union([
    z.boolean(),
    z.enum(["true", "false"]).transform((v) => v === "true"),
  ]).optional(),
  include_summary: z.literal("true").optional(),
});

// Chosen rows (ids) or the list filters; an empty object exports the whole catalog.
export const supplyExportSchema = z.union([
  z.strictObject({ ids: exportIds }),
  z.strictObject({ category: z.enum(supplyCategories).optional(), is_active: z.boolean().optional() }),
]);

// Catalog fields only: stock enters through an approved stock receipt, never through a file.
const supplyImportText = (max: number) => z.string().normalize("NFC").trim().min(1).max(max).regex(/^[^\u0000-\u001f\u007f]+$/u);
export const supplyImportRowSchema = z.strictObject({
  name: supplyImportText(100).transform((value) => value.replace(/\s+/g, " ")),
  category: z.enum(supplyCategories),
  unit: supplyImportText(50),
  unit_price: vndAmount.nullish(),
  low_stock_threshold: z.number().int().min(0).max(2147483647).nullish(),
  image_url: supplyImageUrl,
});
export const supplyImportSchema = z.strictObject({ rows: z.array(supplyImportRowSchema).min(1).max(importRowLimit) });
// "Nước  Suối" and "nước suối" are the same item for duplicate checks.
export const supplyNameKey = (name: string) => name.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

export type SupplyExportInput = z.input<typeof supplyExportSchema>;
export type SupplyImportRow = z.infer<typeof supplyImportRowSchema>;
export type SupplyImportResult = { created: number; restored?: number; skipped: string[] };
export type SupplyStockSummary = { active: number; low_stock: number; inactive: number };
export type SupplyItemPage = Page<SupplyItemDto> & { summary?: SupplyStockSummary };
export type CreateSupplyItemInput = z.infer<typeof createSupplyItemSchema>;
export type UpdateSupplyItemInput = z.infer<typeof updateSupplyItemSchema>;
export type ReceiveSupplyInput = z.infer<typeof receiveSupplySchema>;
export type MovementInput = z.infer<typeof movementSchema>;
export type DepartureSupplySummaryDto = {
  items: { item_id: number; name: string; unit: string; issued: number; returned: number; remaining: number }[];
  issued_recipients?: { item_id: number; staff_id: number; full_name: string }[];
};

export type SupplyItemDto = {
  item_id: number;
  name: string;
  category: SupplyCategory;
  unit: string;
  unit_price: string | null;
  image_url: string | null;
  is_active: boolean;
  low_stock_threshold: number | null;
  on_hand: number;
  created_at: string;
};

export type SupplyTransactionDto = {
  txn_id: number;
  item_id: number;
  txn_type: "Receive" | "Issue" | "Return" | "Dispose";
  quantity: number;
  unit_cost?: string;
  departure_id: number | null;
  created_by_user_id: number;
  idempotency_key: string;
  note: string | null;
  created_at: string;
};
