import "server-only";
import type { DepartureExpensesDto } from "@/schemas/expense";
import type { DepartureExpenseInput } from "@/schemas/expense";
import type { StaffFeeTotal } from "@/schemas/expense";
import type { DataClient, Transaction } from "./database";

const staffSelect = { staff_id: true, full_name: true } as const;
const costSelect = { cost_id: true, cost_type: true, amount: true, description: true, created_at: true,
  staff: { select: staffSelect } } as const;

export async function pageDepartureExpenses(db: DataClient, departureId: number, page: number, pageSize: number) {
  const where = { departure_id: departureId };
  const items = await db.departureCost.findMany({
    where, select: costSelect, orderBy: { cost_id: "desc" }, skip: (page - 1) * pageSize, take: pageSize,
  });
  const totals = await db.departureCost.aggregate({ where, _sum: { amount: true }, _count: true });
  const staff = await db.departureStaff.findMany({
    where, select: { staff: { select: staffSelect } }, distinct: ["staff_id"], orderBy: { staff_id: "asc" },
  });
  const groups = await db.departureCost.groupBy({ by: ["cost_type"], where, _sum: { amount: true } });
  const supplies = await db.$queryRaw<DepartureExpensesDto["supplies"]>`
    WITH issues AS (
      SELECT t.*, SUM(quantity) OVER (
        PARTITION BY item_id, recipient_staff_id ORDER BY txn_id
      ) AS cumulative, (
        SELECT r.unit_cost FROM supply_transactions r
        WHERE r.item_id = t.item_id AND r.txn_type = 'Receive' AND r.txn_id < t.txn_id
        ORDER BY r.txn_id DESC LIMIT 1
      ) AS price
      FROM supply_transactions t WHERE departure_id = ${departureId} AND txn_type = 'Issue'
    ), returns AS (
      SELECT item_id, recipient_staff_id, SUM(quantity) AS qty FROM supply_transactions
      WHERE departure_id = ${departureId} AND txn_type = 'Return' GROUP BY item_id, recipient_staff_id
    ), lots AS (
      SELECT i.*, LEAST(i.quantity, GREATEST(0, i.cumulative - COALESCE(r.qty, 0))) AS used
      FROM issues i LEFT JOIN returns r ON r.item_id = i.item_id
        AND r.recipient_staff_id IS NOT DISTINCT FROM i.recipient_staff_id
    )
    SELECT l.item_id, s.name, s.unit, SUM(l.quantity)::text AS issued,
      SUM(l.quantity - l.used)::text AS returned, SUM(l.used)::text AS used,
      CASE WHEN BOOL_OR(l.used > 0 AND l.price IS NULL) THEN NULL
           ELSE SUM(l.used * COALESCE(l.price, 0))::text END AS amount
    FROM lots l JOIN supply_items s USING (item_id)
    GROUP BY l.item_id, s.name, s.unit ORDER BY s.name, l.item_id
  `;
  return { items, totals, groups, supplies, staff: staff.map(row => row.staff) };
}

export function isStaffAssigned(db: DataClient, departureId: number, staffId: number) {
  return db.departureStaff.findFirst({ where: { departure_id: departureId, staff_id: staffId }, select: { staff_id: true, agreed_fee: true } });
}

export function findExpenseRetry(db: DataClient, key: string) {
  return db.departureCost.findUnique({
    where: { idempotency_key: key },
    select: { ...costSelect, departure_id: true, staff_id: true },
  });
}

export function insertExpense(tx: Transaction, data: DepartureExpenseInput) {
  return tx.departureCost.create({ data, select: costSelect });
}

export function agreedCrewFees(tx: Transaction, departureId: number) {
  return tx.departureStaff.findMany({ where: { departure_id: departureId, agreed_fee: { gt: 0 } },
    select: { dep_staff_id: true, staff_id: true, agreed_fee: true }, orderBy: { dep_staff_id: "asc" } });
}

export function staffFeeTotals(db: DataClient, start: Date, end: Date) {
  return db.$queryRaw<StaffFeeTotal[]>`
    SELECT s.staff_id, s.full_name, count(DISTINCT d.departure_id)::int AS departures, sum(c.amount)::text AS amount
    FROM departure_costs c JOIN departures d USING (departure_id) JOIN staff s USING (staff_id)
    WHERE c.cost_type = 'Staff' AND NOT d.is_demo AND d.departure_date >= ${start} AND d.departure_date < ${end}
    GROUP BY s.staff_id, s.full_name ORDER BY sum(c.amount) DESC, s.staff_id
  `;
}

export function recordedStaffFee(tx: Transaction, departureId: number, staffId: number) {
  return tx.departureCost.aggregate({ where: { departure_id: departureId, staff_id: staffId, cost_type: "Staff" }, _sum: { amount: true } });
}
