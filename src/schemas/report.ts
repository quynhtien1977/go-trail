import { z } from "zod";
import { AppError } from "@/server/errors";

const id = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().max(2147483647));
// Local midnight on 0001-01-01 falls in year 0000 UTC, which PostgreSQL cannot parse.
const reportDate = z.iso.date().refine(value => value >= "0001-01-02");
export const reportFilters = z.strictObject({
  from_date: reportDate,
  to_date: reportDate,
  trip_id: id.optional(),
  departure_id: id.optional(),
});
const revenueQuery = reportFilters.extend({ group_by: z.enum(["day", "trip", "departure"]).default("day") });
const reportYear = z.string().regex(/^\d{4}$/).transform(Number).pipe(z.number().int().min(2));
export const quarterlyRevenueQuery = z.strictObject({
  year: reportYear,
});
export const financeReportQuery = z.strictObject({
  year: z.union([reportYear, z.literal("all")]).optional(),
  group_by: z.enum(["trip", "departure", "staff", "customer"]).default("departure"),
  period: z.enum(["year", "quarter", "month"]).default("quarter"),
  start_month: z.enum(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"]).default("1").transform(Number),
  months: z.enum(["3", "6", "9", "12"]).default("3").transform(Number),
  limit: z.enum(["5", "10", "20", "30", "40", "50"]).default("10").transform(Number),
  page: z.string().regex(/^[1-9]\d{0,3}$/).default("1").transform(Number),
});
export type FinanceGroup = z.infer<typeof financeReportQuery>["group_by"];
export type FinancePeriod = z.infer<typeof financeReportQuery>["period"];
export type FinanceYear = {
  year: number;
  revenue: string;
  departure_cost: string;
  staff_cost: string;
  maintenance_cost: string;
  supplies_cost: string;
  expenses: string;
  balance: string;
  expense_entries: number;
};
export type FinanceMonth = FinanceYear & { month: number };
export type FinancePeriodRanking = {
  label: string;
  total: string;
  other_amount: string;
  items: { id: number; label: string; amount: string }[];
};
type StatusCount = { status: string; count: number };
export type FinanceActivity = {
  departures: StatusCount[];
  invoices: StatusCount[];
  tickets: StatusCount[];
  check_in: StatusCount[];
  stock_receipts: StatusCount[];
  payments: (StatusCount & { amount: string })[];
};
export type FinanceReport = {
  annual: FinanceYear[];
  monthly: FinanceMonth[];
  year: number | null;
  group_by: FinanceGroup;
  period: FinancePeriod;
  columns: { label: string; first_month: number; last_month: number; year?: number }[];
  items: { id: number; label: string; departure_at: string | null; amounts: string[]; total: string }[];
  period_amounts: string[];
  period_total: string;
  period_rankings: FinancePeriodRanking[];
  activity: FinanceActivity;
  limit: number;
  page: number;
  has_more: boolean;
  can_load_more: boolean;
};
export type QuarterlyAmounts = [string, string, string, string];
export type QuarterlyRevenueReport = {
  year: number;
  items: { trip_id: number; trip_name: string; quarters: QuarterlyAmounts; total: string }[];
  totals: QuarterlyAmounts;
  summary: { revenue: string; paid_invoices: number; routes: number; quarters: QuarterlyAmounts };
};
export type ReportPeriod = { start: Date; end: Date; tripId?: number; departureId?: number };
export function parseReport(input: unknown, revenue: boolean) {
  const parsed = (revenue ? revenueQuery : reportFilters).safeParse(input);
  if (!parsed.success) throw new AppError("INVALID_INPUT", 422);
  const data = parsed.data;
  const group = "group_by" in data ? data.group_by as "day" | "trip" | "departure" : "day";
  return { period: reportPeriod(data), group };
}
export function reportPeriod(data: z.infer<typeof reportFilters>): ReportPeriod {
  if (data.from_date > data.to_date) throw new AppError("INVALID_INPUT", 422);
  const start = new Date(data.from_date + "T00:00:00+07:00");
  const end = new Date(new Date(data.to_date + "T00:00:00+07:00").getTime() + 86400000);
  return { start, end, tripId: data.trip_id, departureId: data.departure_id };
}
