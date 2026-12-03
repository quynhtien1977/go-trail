import { z } from "zod";
import type { Page } from "./catalog";

export const expenseTypes = ["Staff", "Fuel", "Toll", "Other"] as const;
export const vndAmount = z.string().trim().regex(/^(0|[1-9]\d{0,13})$/);
const inputId = z.number().int().min(1).max(2147483647);
const queryId = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(inputId);

export const staffFeesQuery = z.strictObject({ year: z.string().regex(/^20\d{2}$/), month: z.string().regex(/^(?:[1-9]|1[0-2])$/).optional() });
export type StaffFeeTotal = { staff_id: number; full_name: string; departures: number; amount: string };

export const expenseQuerySchema = z.strictObject({
  departure_id: queryId,
  page: z.string().regex(/^[1-9]\d{0,3}$/).default("1").transform(Number),
});

export const createExpenseSchema = z.strictObject({
  departure_id: inputId,
  cost_type: z.enum(expenseTypes),
  staff_id: inputId.nullish(),
  amount: vndAmount.refine(value => value !== "0"),
  description: z.string().trim().min(1).max(300),
  idempotency_key: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
}).refine(value => (value.cost_type === "Staff") === (value.staff_id != null));

export type DepartureExpenseInput = z.infer<typeof createExpenseSchema>;
export type DepartureExpenseDto = {
  cost_id: number; cost_type: (typeof expenseTypes)[number]; amount: string;
  description: string; created_at: string | null; staff: { staff_id: number; full_name: string } | null;
};
export type DepartureExpensesDto = Page<DepartureExpenseDto> & {
  can_record_expense: boolean;
  total: string;
  breakdown: { staff: string; vehicle: string; other: string; supplies: string | null; allocated_total: string | null };
  supplies: { item_id: number; name: string; unit: string; issued: string; returned: string; used: string; amount: string | null }[];
  staff: { staff_id: number; full_name: string }[];
};
