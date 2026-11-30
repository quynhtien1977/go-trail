import "server-only";
import type { DepartureExpenseInput } from "@/schemas/expense";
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
  return { items, totals, staff: staff.map(row => row.staff) };
}

export function isStaffAssigned(db: DataClient, departureId: number, staffId: number) {
  return db.departureStaff.findFirst({ where: { departure_id: departureId, staff_id: staffId }, select: { staff_id: true } });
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
