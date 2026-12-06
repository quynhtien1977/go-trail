import "server-only";
import { Prisma } from "@/generated/prisma/client";
import type { DataClient, Transaction } from "./database";

const select = { voucher_id: true, code: true, kind: true, value: true, minimum: true, starts_at: true, ends_at: true,
  usage_limit: true, paused: true, trips: { select: { trip_id: true }, orderBy: { trip_id: "asc" } } } satisfies Prisma.VoucherSelect;
export type VoucherRow = Prisma.VoucherGetPayload<{ select: typeof select }>;

export function listVouchers(tx: DataClient) {
  return tx.voucher.findMany({ select, orderBy: { code: "asc" } });
}
export function listTripApplicableVouchers(tx: DataClient, tripId: number) {
  return tx.voucher.findMany({
    where: { OR: [{ trips: { none: {} } }, { trips: { some: { trip_id: tripId } } }] },
    select,
    orderBy: { code: "asc" },
  });
}
export function findVoucher(tx: DataClient, code: string) {
  return tx.voucher.findUnique({ where: { code }, select });
}
export function findVoucherById(tx: DataClient, id: number) {
  return tx.voucher.findUnique({ where: { voucher_id: id }, select });
}
export async function lockVoucher(tx: Transaction, identity: { id: number } | { code: string }) {
  const rows = "id" in identity
    ? await tx.$queryRaw<{ voucher_id: number }[]>`SELECT voucher_id FROM vouchers WHERE voucher_id = ${identity.id} FOR UPDATE`
    : await tx.$queryRaw<{ voucher_id: number }[]>`SELECT voucher_id FROM vouchers WHERE code = ${identity.code} FOR UPDATE`;
  return rows[0] && tx.voucher.findUnique({ where: { voucher_id: rows[0].voucher_id }, select });
}
export function countVoucherUses(tx: DataClient, id: number, at: Date) {
  return tx.invoice.count({ where: { voucher_id: id, OR: [
    { status: "Paid" }, { status: "Pending", expires_at: { gt: at } },
  ] } });
}
export function listVoucherUses(tx: DataClient, at: Date, id?: number) {
  return tx.invoice.groupBy({ by: ["voucher_id", "status"], where: { voucher_id: id ?? { not: null },
    OR: [{ status: "Paid" }, { status: "Pending", expires_at: { gt: at } }] }, _count: { _all: true } });
}
export async function lockTripScope(tx: Transaction, tripIds: number[]) {
  if (!tripIds.length) return 0;
  const rows = await tx.$queryRaw<{ trip_id: number }[]>`
    SELECT trip_id FROM trips WHERE trip_id IN (${Prisma.join(tripIds)}) ORDER BY trip_id FOR KEY SHARE`;
  return rows.length;
}
export function createVoucher(tx: Transaction, data: Prisma.VoucherCreateInput) {
  return tx.voucher.create({ data, select });
}
export function updateVoucher(tx: Transaction, id: number, data: Prisma.VoucherUpdateInput) {
  return tx.voucher.update({ where: { voucher_id: id }, data, select });
}
