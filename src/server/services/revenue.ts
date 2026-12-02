import "server-only";
import { financeReportQuery, parseReport, quarterlyRevenueQuery, type FinanceReport, type QuarterlyAmounts, type QuarterlyRevenueReport } from "@/schemas/report";
import { requireActor, requireRole, type Actor } from "@/server/auth/authorization";
import { financeGroups, financeYears, quarterlyRevenueRows, revenueReport } from "@/server/repositories/revenue";
import { inTransaction, type Database } from "@/server/repositories/database";
import { AppError } from "@/server/errors";
import { bindDb } from "./bind-db";

export async function readRevenue(db: Database, identity: Actor, input: unknown) {
  requireRole(await requireActor(db, identity), ["Admin"]);
  const { period, group } = parseReport(input, true);
  return revenueReport(db, period, group);
}
export async function readQuarterlyRevenue(db: Database, identity: Actor, input: unknown): Promise<QuarterlyRevenueReport> {
  requireRole(await requireActor(db, identity), ["Admin"]);
  const parsed = quarterlyRevenueQuery.safeParse(input);
  if (!parsed.success) throw new AppError("INVALID_INPUT", 422);
  const { year } = parsed.data;
  const rows = await quarterlyRevenueRows(db, year);
  const items = rows.map(({ trip_id, trip_name, q1, q2, q3, q4, total }) => ({
    trip_id, trip_name, quarters: [q1, q2, q3, q4] as QuarterlyAmounts, total,
  }));
  const sum = (index: 0 | 1 | 2 | 3) => items.reduce((total, item) => total + BigInt(item.quarters[index]), BigInt(0)).toString();
  const [annual] = rows;
  return {
    year, items, totals: [sum(0), sum(1), sum(2), sum(3)],
    summary: {
      revenue: annual?.year_revenue ?? "0",
      paid_invoices: annual?.year_paid ?? 0,
      routes: annual?.year_routes ?? 0,
      quarters: [annual?.year_q1 ?? "0", annual?.year_q2 ?? "0", annual?.year_q3 ?? "0", annual?.year_q4 ?? "0"],
    },
  };
}

const vietnamYear = new Intl.DateTimeFormat("en", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric" });

export async function readFinanceReport(db: Database, identity: Actor, input: unknown, now = new Date()): Promise<FinanceReport> {
  requireRole(await requireActor(db, identity), ["Admin"]);
  const parsed = financeReportQuery.safeParse(input);
  if (!parsed.success) throw new AppError("INVALID_INPUT", 422);
  const latestYear = Number(vietnamYear.format(now));
  const { group_by, period, page } = parsed.data;
  const isTopTen = group_by === "trip" || group_by === "departure";
  const year = parsed.data.year ?? latestYear;
  const startMonth = period === "month" ? parsed.data.start_month : 1;
  const monthCount = period === "month" ? parsed.data.months : 12;
  if (year < latestYear - 2 || year > latestYear || startMonth - 1 + monthCount > 12 ||
    (isTopTen && page !== 1)) throw new AppError("INVALID_INPUT", 422);

  const columns = period === "year" ? [] : period === "quarter"
    ? Array.from({ length: 4 }, (_, index) => ({ label: `Quý ${index + 1}`, first_month: index * 3 + 1, last_month: index * 3 + 3 }))
    : Array.from({ length: monthCount }, (_, index) => {
      const month = startMonth + index;
      return { label: `Tháng ${month}`, first_month: month, last_month: month };
    });
  const pageSize = isTopTen ? 10 : 20;
  return inTransaction(db, async tx => {
    const annual = await financeYears(tx, latestYear);
    const results = await financeGroups(tx, { year, startMonth, monthCount, group: group_by,
      limit: isTopTen ? pageSize : pageSize + 1, offset: (page - 1) * pageSize });
    const rows = results.filter(row => row.id !== null);
    const amounts = (monthly: Record<string, string>) => columns.map(column => {
      let subtotal = BigInt(0);
      for (let month = column.first_month; month <= column.last_month; month++) subtotal += BigInt(monthly[month] ?? "0");
      return subtotal.toString();
    });
    const items = rows.slice(0, pageSize).map(row => ({
      id: row.id, label: row.label, departure_at: row.departure_at?.toISOString() ?? null,
      amounts: amounts(row.monthly), total: row.total,
    }));
    return { annual, year, group_by, period, columns, items, period_amounts: amounts(results[0].period_monthly),
      period_total: results[0].period_total, page,
      has_more: rows.length > pageSize };
  }, { isolationLevel: "RepeatableRead" });
}

export const revenueService = bindDb({ readRevenue, readQuarterlyRevenue, readFinanceReport });
