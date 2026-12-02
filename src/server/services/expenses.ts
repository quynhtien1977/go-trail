import "server-only";
import { createExpenseSchema, expenseQuerySchema, staffFeesQuery, type DepartureExpenseDto, type DepartureExpensesDto } from "@/schemas/expense";
import { writeAudit } from "@/server/audit";
import { requireActor, requireRole, type Actor } from "@/server/auth/authorization";
import { AppError } from "@/server/errors";
import { inTransaction, type Database } from "@/server/repositories/database";
import { findDeparture, lockDeparture } from "@/server/repositories/departures";
import { findExpenseRetry, insertExpense, isStaffAssigned, pageDepartureExpenses, recordedStaffFee, staffFeeTotals } from "@/server/repositories/expenses";
import { bindDb } from "./bind-db";

function expenseDto(row: Awaited<ReturnType<typeof insertExpense>>): DepartureExpenseDto {
  const { cost_id, cost_type, amount, description, created_at, staff } = row;
  return { cost_id, cost_type, amount: amount.toFixed(0), description, created_at: created_at?.toISOString() ?? null, staff };
}

export async function readDepartureExpenses(db: Database, identity: Actor, input: unknown): Promise<DepartureExpensesDto> {
  requireRole(await requireActor(db, identity), ["Admin"]);
  const parsed = expenseQuerySchema.safeParse(input);
  if (!parsed.success) throw new AppError("INVALID_INPUT", 422);
  const { departure_id, page } = parsed.data;
  return inTransaction(db, async tx => {
    const departure = await findDeparture(tx, departure_id);
    if (!departure || departure.is_demo) throw new AppError("NOT_FOUND", 404);
    const pageSize = 20;
    const { items, totals, staff, groups, supplies } = await pageDepartureExpenses(tx, departure_id, page, pageSize);
    const total = totals._sum.amount?.toFixed(0) ?? "0";
    const direct = (type: string) => BigInt(groups.find(group => group.cost_type === type)?._sum.amount?.toFixed(0) ?? "0");
    const materialCost = supplies.every(row => row.amount !== null)
      ? supplies.reduce((sum, row) => sum + BigInt(row.amount!), BigInt(0)) : null;
    return { items: items.map(expenseDto), staff, total, supplies,
      breakdown: { staff: String(direct("Staff")), vehicle: String(direct("Fuel") + direct("Toll")), other: String(direct("Other")),
        supplies: materialCost?.toString() ?? null, allocated_total: materialCost === null ? null : String(BigInt(total) + materialCost) },
      pagination: { page, pageSize, totalItems: totals._count, totalPages: Math.ceil(totals._count / pageSize) } };
  }, { isolationLevel: "RepeatableRead" });
}

export async function recordDepartureExpense(db: Database, identity: Actor, input: unknown): Promise<DepartureExpenseDto> {
  requireRole(await requireActor(db, identity), ["Admin"]);
  const parsed = createExpenseSchema.safeParse(input);
  if (!parsed.success) throw new AppError("INVALID_INPUT", 422);
  const data = parsed.data;
  return inTransaction(db, async tx => {
    const departure = await lockDeparture(tx, data.departure_id);
    if (!departure || departure.is_demo) throw new AppError("NOT_FOUND", 404);
    const actor = await requireActor(tx, identity);
    requireRole(actor, ["Admin"]);
    const previous = await findExpenseRetry(tx, data.idempotency_key);
    if (previous) {
      if (previous.departure_id === data.departure_id && previous.cost_type === data.cost_type &&
        previous.staff_id === (data.staff_id ?? null) && previous.amount.toFixed(0) === data.amount &&
        previous.description === data.description) return expenseDto(previous);
      throw new AppError("RESOURCE_CONFLICT", 409);
    }
    if (data.staff_id != null) {
      const assignment = await isStaffAssigned(tx, data.departure_id, data.staff_id);
      if (!assignment) throw new AppError("INVALID_INPUT", 422);
      if (assignment.agreed_fee != null) {
        if (departure.status === "Ended") throw new AppError("RESOURCE_CONFLICT", 409);
        const prior = await recordedStaffFee(tx, data.departure_id, data.staff_id);
        const paid = BigInt(prior._sum.amount?.toFixed(0) ?? "0");
        if (paid + BigInt(data.amount) > BigInt(assignment.agreed_fee.toFixed(0))) throw new AppError("RESOURCE_CONFLICT", 409);
      }
    }
    try {
      const saved = await insertExpense(tx, data);
      await writeAudit(tx, actor.user_id, { action: "MoneyRecorded", table_name: "departure_costs", record_id: saved.cost_id, amount: data.amount });
      return expenseDto(saved);
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "P2002") throw new AppError("RESOURCE_CONFLICT", 409);
      throw error;
    }
  });
}

export async function readStaffFees(db: Database, identity: Actor, input: unknown) {
  requireRole(await requireActor(db, identity), ["Admin"]);
  const query = staffFeesQuery.safeParse(input);
  if (!query.success) throw new AppError("INVALID_INPUT", 422);
  const year = Number(query.data.year);
  const month = Number(query.data.month ?? 1) - 1;
  const boundary = (offset: number) => new Date(Date.UTC(year, month + offset, 1, -7));
  return staffFeeTotals(db, boundary(0), boundary(query.data.month ? 1 : 12));
}

export const expenseService = bindDb({ readDepartureExpenses, recordDepartureExpense, readStaffFees });
