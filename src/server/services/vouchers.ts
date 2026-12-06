import "server-only";
import { z } from "zod";
import { voucherEditSchema, voucherWriteSchema, type VoucherDto } from "@/schemas/fare";
import { requireActor, requireRole, type Actor } from "@/server/auth/authorization";
import { writeAudit } from "@/server/audit";
import { AppError } from "@/server/errors";
import { inTransaction, type Database, type Transaction } from "@/server/repositories/database";
import * as vouchers from "@/server/repositories/vouchers";
import { bindDb } from "./bind-db";

function dto(row: vouchers.VoucherRow, paid = 0, held = 0): VoucherDto {
  const { trips, kind, value, minimum, starts_at, ends_at, ...rest } = row;
  return { ...rest, kind: kind === "percent" ? "percent" : "fixed", value: value.toFixed(0), minimum: minimum.toFixed(0),
    starts_at: starts_at?.toISOString() ?? null, ends_at: ends_at?.toISOString() ?? null, trip_ids: trips.map(item => item.trip_id),
    paid_count: paid, held_count: held };
}

async function assertAdmin(tx: Transaction, identity: Actor) {
  const actor = await requireActor(tx, identity);
  requireRole(actor, ["Admin"]);
  return actor;
}

export async function listManagedVouchers(db: Database, identity: Actor, now = new Date()) {
  return inTransaction(db, async tx => {
    await assertAdmin(tx, identity);
    const rows = await vouchers.listVouchers(tx);
    const uses = await vouchers.listVoucherUses(tx, now);
    const counts = new Map(uses.map(row => [`${row.voucher_id}:${row.status}`, row._count._all]));
    return rows.map(row => dto(row, counts.get(`${row.voucher_id}:Paid`), counts.get(`${row.voucher_id}:Pending`)));
  }, { isolationLevel: "RepeatableRead" });
}

async function save(db: Database, identity: Actor, input: unknown, id?: number) {
  const result = (id === undefined ? voucherWriteSchema : voucherEditSchema).safeParse(input);
  if (!result.success) throw new AppError("INVALID_INPUT", 422);
  const { trip_ids, starts_at, ends_at, ...fields } = result.data;
  try {
    return await inTransaction(db, async tx => {
      const actor = await assertAdmin(tx, identity);
      if (await vouchers.lockTripScope(tx, trip_ids) !== trip_ids.length) throw new AppError("INVALID_INPUT", 422);
      const current = id === undefined ? null : await vouchers.lockVoucher(tx, { id });
      if (id !== undefined && !current) throw new AppError("NOT_FOUND", 404);
      const now = new Date();
      if (current && fields.usage_limit < await vouchers.countVoucherUses(tx, current.voucher_id, now)) {
        throw new AppError("RESOURCE_CONFLICT", 409);
      }
      const scope = trip_ids.map(trip_id => ({ trip: { connect: { trip_id } } }));
      const data = { ...fields, starts_at: starts_at ? new Date(starts_at) : null, ends_at: ends_at ? new Date(ends_at) : null };
      const row = current
        ? await vouchers.updateVoucher(tx, current.voucher_id, { ...data, trips: { deleteMany: {}, create: scope } })
        : await vouchers.createVoucher(tx, { ...data, paused: fields.paused ?? false, trips: { create: scope } });
      await writeAudit(tx, actor.user_id, { action: "VoucherChanged", record_id: row.voucher_id, change: current ? "updated" : "created" });
      const uses = current ? await vouchers.listVoucherUses(tx, now, row.voucher_id) : [];
      return dto(row, uses.find(item => item.status === "Paid")?._count._all, uses.find(item => item.status === "Pending")?._count._all);
    });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      throw new AppError("RESOURCE_CONFLICT", 409);
    }
    throw error;
  }
}

const pauseSchema = z.strictObject({ paused: z.boolean() });

export async function readManagedVoucher(db: Database, identity: Actor, id: number) {
  return inTransaction(db, async tx => {
    await assertAdmin(tx, identity);
    const row = await vouchers.findVoucherById(tx, id);
    if (!row) throw new AppError("NOT_FOUND", 404);
    const uses = await vouchers.listVoucherUses(tx, new Date(), id);
    return dto(row, uses.find(item => item.status === "Paid")?._count._all, uses.find(item => item.status === "Pending")?._count._all);
  }, { isolationLevel: "RepeatableRead" });
}

export async function editManagedVoucher(db: Database, identity: Actor, id: number, input: unknown) {
  const parsed = pauseSchema.safeParse(input);
  if (!parsed.success) return save(db, identity, input, id);
  return inTransaction(db, async tx => {
    const actor = await assertAdmin(tx, identity);
    const current = await vouchers.lockVoucher(tx, { id });
    if (!current) throw new AppError("NOT_FOUND", 404);
    const row = current.paused === parsed.data.paused ? current : await vouchers.updateVoucher(tx, id, parsed.data);
    if (row !== current) await writeAudit(tx, actor.user_id, { action: "VoucherChanged", record_id: id, change: "updated" });
    const uses = await vouchers.listVoucherUses(tx, new Date(), id);
    return dto(row, uses.find(item => item.status === "Paid")?._count._all, uses.find(item => item.status === "Pending")?._count._all);
  });
}

export const createManagedVoucher = (db: Database, identity: Actor, input: unknown) => save(db, identity, input);
export const voucherService = bindDb({ listManagedVouchers, readManagedVoucher,
  create: createManagedVoucher, edit: editManagedVoucher,
});
