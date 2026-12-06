import "server-only";
import type { DataClient, Transaction } from "./database";

const supplierView = { supplier_id: true, name: true, website_url: true } as const;

export function listSuppliers(db: DataClient) {
  return db.supplier.findMany({ where: { is_active: true, deleted_at: null }, orderBy: [{ name: "asc" }, { supplier_id: "asc" }],
    select: supplierView });
}

export async function lockSupplierForReceipt(tx: Transaction, supplierId: number) {
  const [supplier] = await tx.$queryRaw<{ name: string }[]>`
    SELECT name FROM suppliers WHERE supplier_id = ${supplierId} AND is_active AND deleted_at IS NULL FOR SHARE
  `;
  return supplier;
}

export async function lockSupplierForRemoval(tx: Transaction, supplierId: number) {
  const [supplier] = await tx.$queryRaw<{ deleted_at: Date | null }[]>`
    SELECT deleted_at FROM suppliers WHERE supplier_id = ${supplierId} FOR UPDATE
  `;
  return supplier;
}

export async function supplierHasOpenReceipts(db: DataClient, supplierId: number) {
  const receipt = await db.stockReceipt.findFirst({
    where: { supplier_id: supplierId, deleted_at: null, status: { not: "Posted" } },
    select: { receipt_id: true },
  });
  return receipt !== null;
}

export function markSupplierDeleted(tx: Transaction, supplierId: number, now: Date) {
  return tx.supplier.update({ where: { supplier_id: supplierId }, data: { is_active: false, deleted_at: now } });
}

export function createSupplier(db: DataClient, data: { name: string; website_url: string | null }) {
  return db.supplier.create({ data, select: supplierView });
}

export async function restoreSupplier(tx: Transaction, name: string, websiteUrl: string | null) {
  const [supplier] = await tx.supplier.updateManyAndReturn({ where: { name, deleted_at: { not: null } },
    data: { is_active: true, deleted_at: null, website_url: websiteUrl }, select: supplierView });
  return supplier;
}
