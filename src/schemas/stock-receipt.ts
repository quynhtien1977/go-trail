import { z } from "zod";
import { vndAmount } from "./expense";
import type { Page } from "./catalog";

export const stockReceiptStatuses = ["Draft", "Pending", "Returned", "Posted"] as const;
export type StockReceiptStatus = (typeof stockReceiptStatuses)[number];
const id = z.number().int().min(1).max(2147483647);
const version = z.number().int().min(0).max(2147483646);
const key = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/);
const signedVnd = z.string().trim().regex(/^(0|-?[1-9]\d{0,13})$/);
const line = z.strictObject({ item_id: id, quantity: z.number().int().min(1).max(1_000_000), unit_cost: vndAmount });
const fields = z.strictObject({
  supplier_id: id.nullish(),
  supplier_name: z.string().trim().min(2).max(160).nullish(),
  supplier_tax_id: z.string().trim().regex(/^[A-Za-z0-9.-]{5,32}$/).nullish(),
  invoice_number: z.string().trim().min(1).max(80).nullish(),
  invoice_date: z.iso.date().refine(date => date.slice(0, 4) !== "0000").nullish(),
  adjustment: signedVnd,
  invoice_total: vndAmount,
  note: z.string().trim().max(500).nullish(),
  lines: z.array(line).min(1).max(30),
});
export type StockReceiptFields = z.infer<typeof fields>;
export const createStockReceiptSchema = fields.extend({ idempotency_key: key });
export const updateStockReceiptSchema = fields.extend({ version });
export const stockReceiptActionSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("submit"), version }),
  z.strictObject({ action: z.literal("approve"), version }),
  z.strictObject({ action: z.literal("return"), version, reason: z.string().trim().min(3).max(500) }),
]);
export const stockReceiptListSchema = z.strictObject({
  page: z.string().regex(/^[1-9]\d{0,3}$/).default("1").transform(Number),
  status: z.enum(stockReceiptStatuses).optional(),
  source: z.enum(["current", "legacy"]).default("current"),
  supplier_id: z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(id).optional(),
});
export type StockReceiptSummary = {
  receipt_id: number; supplier_id: number | null; supplier_name: string | null; invoice_number: string | null; invoice_date: string | null;
  status: StockReceiptStatus; invoice_total: string; author_name: string; created_at: string;
};
export type StockReceiptDetail = StockReceiptSummary & {
  version: number; supplier_tax_id: string | null; note: string | null; adjustment: string;
  reviewer_name: string | null; review_note: string | null; posted_at: string | null; simulated_paid_at: string | null;
  lines: { item_id: number; item_name: string; unit: string; quantity: number; unit_cost: string }[];
};
export type LegacyReceipt = {
  txn_id: number; item_name: string; unit: string; quantity: number; unit_cost: string | null; created_at: string;
  note: string | null;
};
export type StockReceiptPage = Page<StockReceiptSummary>;
export type LegacyReceiptPage = Page<LegacyReceipt>;
export type StockReceiptCounts = Record<StockReceiptStatus, number>;
export type StockReceiptList = { source: "current"; page: StockReceiptPage; summary: StockReceiptCounts }
  | { source: "legacy"; page: LegacyReceiptPage };
