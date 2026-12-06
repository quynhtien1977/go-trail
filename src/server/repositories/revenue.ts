import "server-only";
import { Prisma } from "@/generated/prisma/client";
import type { DataClient } from "./database";
import type { FinanceActivity, FinanceGroup, FinanceMonth, FinanceYear, ReportPeriod } from "@/schemas/report";

type RevenueRow = {
  bucket: string | null; is_total: boolean;
  ticket_revenue: string; received: string; surplus: string; needs_review_amount: string;
  needs_review_count: number; pending: number; paid: number; expired: number;
};

// Receipts at the same instant still have a deterministic first payment.
const firstPaidFare = Prisma.sql`p.status = 'Success' AND i.status = 'Paid' AND p.payment_id = (
  SELECT s.payment_id FROM payments s WHERE s.invoice_id = i.invoice_id AND s.status = 'Success'
  ORDER BY s.created_at, s.payment_id LIMIT 1
)`;

export async function revenueReport(db: DataClient, period: ReportPeriod, group: "day" | "trip" | "departure") {
  const { start, end, tripId, departureId } = period;
  const scope = Prisma.sql`(d.departure_id IS NULL OR d.is_demo = FALSE)
    ${tripId === undefined ? Prisma.empty : Prisma.sql`AND d.trip_id = ${tripId}`}
    ${departureId === undefined ? Prisma.empty : Prisma.sql`AND d.departure_id = ${departureId}`}`;
  const bucket = { day: Prisma.sql`to_char(event_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD')`,
    trip: Prisma.sql`trip_id::text`, departure: Prisma.sql`departure_id::text` }[group];
  // Revenue follows the first successful receipt; invoice counts use creation date and current effective status.
  const rows = await db.$queryRaw<RevenueRow[]>`
    WITH events AS (
      SELECT p.created_at AS event_at, d.trip_id, d.departure_id,
        CASE WHEN ${firstPaidFare} THEN i.total_amount ELSE 0 END AS revenue,
        CASE WHEN p.status = 'Success' THEN p.amount ELSE 0 END AS received,
        CASE WHEN p.status = 'NeedsReview' THEN p.amount ELSE 0 END AS review_amount,
        (p.status = 'NeedsReview')::int AS review_count, NULL::text AS invoice_status
      FROM payments p LEFT JOIN invoices i USING (invoice_id) LEFT JOIN departures d USING (departure_id)
      WHERE p.created_at >= ${start.toISOString()}::timestamptz AND p.created_at < ${end.toISOString()}::timestamptz AND ${scope}
      UNION ALL
      SELECT i.created_at, d.trip_id, d.departure_id, 0, 0, 0, 0,
        CASE WHEN i.status = 'Pending' AND i.expires_at <= CURRENT_TIMESTAMP
          THEN 'Expired' ELSE i.status::text END
      FROM invoices i JOIN departures d USING (departure_id)
      WHERE i.created_at >= ${start.toISOString()}::timestamptz AND i.created_at < ${end.toISOString()}::timestamptz AND ${scope}
    ), grouped AS (SELECT *, ${bucket} AS bucket FROM events)
    SELECT bucket, GROUPING(bucket) = 1 AS is_total,
      COALESCE(SUM(revenue), 0)::text AS ticket_revenue, COALESCE(SUM(received), 0)::text AS received,
      COALESCE(SUM(received - revenue), 0)::text AS surplus,
      COALESCE(SUM(review_amount), 0)::text AS needs_review_amount, COALESCE(SUM(review_count), 0)::int AS needs_review_count,
      COUNT(*) FILTER (WHERE invoice_status = 'Paid')::int AS paid,
      COUNT(*) FILTER (WHERE invoice_status = 'Pending')::int AS pending,
      COUNT(*) FILTER (WHERE invoice_status = 'Expired')::int AS expired
    FROM grouped GROUP BY GROUPING SETS ((bucket), ()) ORDER BY is_total DESC, bucket`;
  const [total, ...groups] = rows;
  const metrics = (row: RevenueRow) => ({
    ticket_revenue: row.ticket_revenue, received: row.received, surplus: row.surplus,
    needs_review_amount: row.needs_review_amount, needs_review_count: row.needs_review_count,
    pending: row.pending, paid: row.paid, expired: row.expired,
  });
  return { group_by: group, totals: metrics(total), groups: groups.map(row => ({ bucket: row.bucket, ...metrics(row) })) };
}

type QuarterlyRevenueRow = {
  trip_id: number; trip_name: string; q1: string; q2: string; q3: string; q4: string; total: string;
  year_revenue: string; year_paid: number; year_routes: number;
  year_q1: string; year_q2: string; year_q3: string; year_q4: string;
};

export function quarterlyRevenueRows(db: DataClient, year: number) {
  return db.$queryRaw<QuarterlyRevenueRow[]>`
    WITH fares AS (
      SELECT d.trip_id, i.total_amount, EXTRACT(QUARTER FROM p.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh') AS quarter
      FROM payments p JOIN invoices i USING (invoice_id) JOIN departures d USING (departure_id)
      WHERE p.created_at >= make_timestamptz(${year}::int, 1, 1, 0, 0, 0, 'Asia/Ho_Chi_Minh')
        AND p.created_at < make_timestamptz(${year + 1}::int, 1, 1, 0, 0, 0, 'Asia/Ho_Chi_Minh')
        AND d.is_demo = FALSE AND ${firstPaidFare}
    ), routes AS (
      SELECT t.trip_id, t.name AS trip_name,
        COALESCE(SUM(f.total_amount) FILTER (WHERE f.quarter = 1), 0) AS q1,
        COALESCE(SUM(f.total_amount) FILTER (WHERE f.quarter = 2), 0) AS q2,
        COALESCE(SUM(f.total_amount) FILTER (WHERE f.quarter = 3), 0) AS q3,
        COALESCE(SUM(f.total_amount) FILTER (WHERE f.quarter = 4), 0) AS q4,
        SUM(f.total_amount) AS total, COUNT(*) AS paid
      FROM fares f JOIN trips t USING (trip_id)
      GROUP BY t.trip_id, t.name
    )
    SELECT trip_id, trip_name, q1::text, q2::text, q3::text, q4::text, total::text,
      (SUM(total) OVER ())::text AS year_revenue,
      (SUM(paid) OVER ())::int AS year_paid,
      (COUNT(*) FILTER (WHERE total > 0) OVER ())::int AS year_routes,
      (SUM(q1) OVER ())::text AS year_q1, (SUM(q2) OVER ())::text AS year_q2,
      (SUM(q3) OVER ())::text AS year_q3, (SUM(q4) OVER ())::text AS year_q4
    FROM routes
    ORDER BY routes.total DESC, trip_id ASC
    LIMIT 10
  `;
}

function monthBoundary(year: number, month: number) {
  return Prisma.sql`make_timestamptz(${year}::int, ${month}::int, 1, 0, 0, 0, 'Asia/Ho_Chi_Minh')`;
}

export async function financeTotals(db: DataClient, latestYear: number) {
  const firstYear = latestYear - 2;
  const nextYear = latestYear + 1;
  const start = monthBoundary(firstYear, 1);
  const end = monthBoundary(nextYear, 1);
  const rows = await db.$queryRaw<(FinanceYear & { month: number | null })[]>`
    WITH receipts AS (
      SELECT date_trunc('month', p.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS month_start,
        SUM(i.total_amount) AS revenue
      FROM payments p JOIN invoices i USING (invoice_id) JOIN departures d USING (departure_id)
      WHERE p.created_at >= ${start} AND p.created_at < ${end} AND NOT d.is_demo AND ${firstPaidFare}
      GROUP BY 1
    ), costs AS (
      SELECT date_trunc('month', d.departure_date AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS month_start,
        c.amount AS departure_cost, CASE WHEN c.cost_type = 'Staff' THEN c.amount ELSE 0 END AS staff_cost,
        0::numeric AS maintenance_cost, 0::numeric AS supplies_cost
      FROM departure_costs c JOIN departures d USING (departure_id)
      WHERE d.departure_date >= ${start} AND d.departure_date < ${end} AND NOT d.is_demo
      UNION ALL
      SELECT date_trunc('month', m.start_date::timestamp)::date, 0, 0, m.cost, 0
      FROM vehicle_maintenance m
      WHERE m.start_date >= make_date(${firstYear}::int, 1, 1)
        AND m.start_date < make_date(${nextYear}::int, 1, 1)
      UNION ALL
      SELECT date_trunc('month', s.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, 0, 0, 0, s.unit_cost * s.quantity
      FROM supply_transactions s
      WHERE s.txn_type = 'Receive' AND s.receipt_line_id IS NULL
        AND s.unit_cost IS NOT NULL AND s.created_at >= ${start} AND s.created_at < ${end}
      UNION ALL
      SELECT date_trunc('month', r.posted_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, 0, 0, 0, r.invoice_total
      FROM stock_receipts r
      WHERE r.status = 'Posted' AND r.posted_at >= ${start} AND r.posted_at < ${end}
    ), expense_totals AS (
      SELECT month_start, SUM(departure_cost) AS departure_cost, SUM(staff_cost) AS staff_cost,
        SUM(maintenance_cost) AS maintenance_cost, SUM(supplies_cost) AS supplies_cost,
        COUNT(*)::int AS expense_entries
      FROM costs GROUP BY month_start
    ), monthly AS (
      SELECT EXTRACT(YEAR FROM months.start)::int AS year, EXTRACT(MONTH FROM months.start)::int AS month,
        COALESCE(revenue, 0) AS revenue, COALESCE(departure_cost, 0) AS departure_cost,
        COALESCE(staff_cost, 0) AS staff_cost, COALESCE(supplies_cost, 0) AS supplies_cost,
        COALESCE(maintenance_cost, 0) AS maintenance_cost, COALESCE(expense_entries, 0) AS expense_entries
      FROM generate_series(make_date(${firstYear}::int, 1, 1)::timestamp,
        make_date(${latestYear}::int, 12, 1)::timestamp, INTERVAL '1 month') AS months(start)
      LEFT JOIN receipts ON receipts.month_start = months.start::date
      LEFT JOIN expense_totals ON expense_totals.month_start = months.start::date
    ), totals AS (
      SELECT year, month, SUM(revenue) AS revenue, SUM(departure_cost) AS departure_cost, SUM(staff_cost) AS staff_cost,
        SUM(maintenance_cost) AS maintenance_cost, SUM(supplies_cost) AS supplies_cost, SUM(expense_entries)::int AS expense_entries
      FROM monthly GROUP BY year, ROLLUP(month)
    )
    SELECT year, month, revenue::text, departure_cost::text, staff_cost::text, maintenance_cost::text, supplies_cost::text, expense_entries,
      (departure_cost + maintenance_cost + supplies_cost)::text AS expenses,
      (revenue - departure_cost - maintenance_cost - supplies_cost)::text AS balance
    FROM totals ORDER BY year DESC, month NULLS LAST`;
  const annual: FinanceYear[] = [];
  const monthly: FinanceMonth[] = [];
  for (const { month, ...row } of rows) {
    if (month === null) annual.push(row);
    else monthly.push({ ...row, month });
  }
  return { annual, monthly };
}

type FinanceGroupRow = {
  period_total: string;
  period_monthly: Record<string, string>;
} & (
  { id: number; label: string; departure_at: Date | null; monthly: Record<string, string>; total: string } |
  { id: null; label: null; departure_at: null; monthly: null; total: null }
);

type FinanceWindow = { year: number; startMonth: number; monthCount: number };

function financeBounds({ year, startMonth, monthCount }: FinanceWindow) {
  const endIndex = startMonth - 1 + monthCount;
  return { start: monthBoundary(year, startMonth), end: monthBoundary(year + Math.floor(endIndex / 12), endIndex % 12 + 1) };
}

function financeMonth(year: number) {
  return Prisma.sql`(EXTRACT(YEAR FROM p.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::int - ${year}::int) * 12
    + EXTRACT(MONTH FROM p.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::int`;
}

function financeFares(scope: FinanceWindow & { group: FinanceGroup }) {
  const { year, group } = scope;
  const { start, end } = financeBounds(scope);
  const keys = {
    trip: { id: Prisma.sql`t.trip_id`, label: Prisma.sql`t.name`, date: Prisma.sql`NULL::timestamptz` },
    departure: { id: Prisma.sql`d.departure_id`, label: Prisma.sql`t.name`, date: Prisma.sql`d.departure_date` },
    staff: { id: Prisma.sql`COALESCE(i.responsible_user_id, 0)`,
      label: Prisma.sql`COALESCE(i.responsible_name_snapshot, 'Chưa có nhân viên phụ trách')`, date: Prisma.sql`NULL::timestamptz` },
    customer: { id: Prisma.sql`i.customer_id`, label: Prisma.sql`u.full_name`, date: Prisma.sql`NULL::timestamptz` },
  };
  const expressions = keys[group];
  return Prisma.sql`SELECT ${expressions.id} AS id, ${expressions.label} AS label, ${expressions.date} AS departure_at,
        ${financeMonth(year)} AS month,
        i.total_amount, p.created_at, p.payment_id
      FROM payments p JOIN invoices i USING (invoice_id) JOIN departures d USING (departure_id)
      JOIN trips t USING (trip_id) JOIN users u ON u.user_id = i.customer_id
      WHERE p.created_at >= ${start} AND p.created_at < ${end} AND NOT d.is_demo AND ${firstPaidFare}`;
}

export function financeGroups(db: DataClient, scope: FinanceWindow & { group: FinanceGroup; limit: number; offset: number }) {
  return db.$queryRaw<FinanceGroupRow[]>`
    WITH fares AS (${financeFares(scope)}), ranked AS (
      SELECT id, SUM(total_amount) AS total
      FROM fares GROUP BY id ORDER BY total DESC, id
      LIMIT ${scope.limit} OFFSET ${scope.offset}
    ), monthly AS (
      SELECT f.id, f.month, SUM(f.total_amount) AS total
      FROM fares f JOIN ranked r USING (id) GROUP BY f.id, f.month
    ), names AS (
      SELECT DISTINCT ON (f.id) f.id, f.label, f.departure_at
      FROM fares f JOIN ranked r USING (id)
      ORDER BY f.id, f.created_at DESC, f.payment_id DESC
    ), monthly_totals AS (
      SELECT month, SUM(total_amount) AS total FROM fares GROUP BY month
    ), subjects AS (
      SELECT r.id, n.label, n.departure_at, r.total, jsonb_object_agg(m.month, m.total::text) AS monthly
      FROM ranked r JOIN monthly m USING (id) JOIN names n USING (id)
      GROUP BY r.id, n.label, n.departure_at, r.total
    )
    SELECT s.id, s.label, s.departure_at, s.total::text, s.monthly, period.period_total, period.period_monthly
    FROM (
      SELECT COALESCE(SUM(total), 0)::text AS period_total,
        COALESCE(jsonb_object_agg(month, total::text), '{}'::jsonb) AS period_monthly
      FROM monthly_totals
    ) period LEFT JOIN subjects s ON TRUE
    ORDER BY s.total DESC, s.id`;
}

export function financePeriodRankings(db: DataClient, scope: FinanceWindow & {
  group: FinanceGroup; monthsPerPeriod: number; limit: number;
}) {
  return db.$queryRaw<{ period_index: number; id: number; label: string; amount: string }[]>`
    WITH fares AS (${financeFares(scope)}), period_fares AS (
      SELECT *, (month - ${scope.startMonth}::int) / ${scope.monthsPerPeriod}::int AS period_index FROM fares
    ), totals AS (
      SELECT period_index, id, SUM(total_amount) AS amount
      FROM period_fares GROUP BY period_index, id HAVING SUM(total_amount) > 0
    ), ranked AS (
      SELECT *, ROW_NUMBER() OVER (PARTITION BY period_index ORDER BY amount DESC, id) AS rank FROM totals
    ), names AS (
      SELECT DISTINCT ON (f.period_index, f.id) f.period_index, f.id, f.label
      FROM period_fares f JOIN ranked r USING (period_index, id)
      WHERE r.rank <= ${scope.limit}
      ORDER BY f.period_index, f.id, f.created_at DESC, f.payment_id DESC
    )
    SELECT r.period_index, r.id, n.label, r.amount::text
    FROM ranked r JOIN names n USING (period_index, id)
    ORDER BY r.period_index, r.rank`;
}

export async function financeActivity(db: DataClient, scope: FinanceWindow, now: Date): Promise<FinanceActivity> {
  const { start, end } = financeBounds(scope);
  const rows = await db.$queryRaw<{ kind: keyof FinanceActivity; status: string; count: number; amount: string | null }[]>`
    WITH booked AS (
      SELECT i.invoice_id,
        CASE WHEN i.status = 'Pending' AND i.expires_at <= ${now.toISOString()}::timestamptz
          THEN 'Expired' ELSE i.status::text END AS status
      FROM invoices i JOIN departures d USING (departure_id)
      WHERE i.created_at >= ${start} AND i.created_at < ${end} AND NOT d.is_demo
    ), boarding AS (
      SELECT CASE WHEN t.status = 'Pending' AND b.status = 'Expired' THEN 'Cancelled' ELSE t.status::text END AS status,
        t.check_in_status, b.status AS invoice_status
      FROM invoice_details t JOIN booked b USING (invoice_id)
    ), activity AS (
      SELECT 'invoices' AS kind, status, COUNT(*)::int AS count, NULL::text AS amount
      FROM booked GROUP BY 2
      UNION ALL SELECT 'tickets', status, COUNT(*)::int, NULL FROM boarding GROUP BY 2
      UNION ALL SELECT 'check_in', check_in_status::text, COUNT(*)::int, NULL
      FROM boarding WHERE status = 'Valid' AND invoice_status = 'Paid' GROUP BY 2
      UNION ALL SELECT 'departures', status::text, COUNT(*)::int, NULL
      FROM departures WHERE departure_date >= ${start} AND departure_date < ${end} AND NOT is_demo GROUP BY 2
      UNION ALL SELECT 'stock_receipts', status::text, COUNT(*)::int, NULL
      FROM stock_receipts WHERE created_at >= ${start} AND created_at < ${end} GROUP BY 2
      UNION ALL SELECT 'payments', p.status::text, COUNT(*)::int, SUM(p.amount)::text
      FROM payments p LEFT JOIN invoices i USING (invoice_id) LEFT JOIN departures d USING (departure_id)
      WHERE p.created_at >= ${start} AND p.created_at < ${end} AND d.is_demo IS DISTINCT FROM TRUE GROUP BY 2
    )
    SELECT * FROM activity ORDER BY kind, status`;
  const activity: FinanceActivity = { invoices: [], tickets: [], check_in: [], departures: [], stock_receipts: [], payments: [] };
  for (const { kind, status, count, amount } of rows) {
    if (kind === "payments") activity.payments.push({ status, count, amount: amount ?? "0" });
    else activity[kind].push({ status, count });
  }
  return activity;
}
