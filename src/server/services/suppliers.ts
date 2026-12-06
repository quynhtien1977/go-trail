import "server-only";
import { createSupplierSchema } from "@/schemas/suppliers";
import { requireActor, requireRole, type Actor } from "@/server/auth/authorization";
import { writeAudit } from "@/server/audit";
import { AppError } from "@/server/errors";
import { inTransaction, type Database } from "@/server/repositories/database";
import { isUniqueConflict } from "@/server/repositories/inventory";
import * as suppliers from "@/server/repositories/suppliers";
import { bindDb } from "./bind-db";

export async function listSuppliers(db: Database, identity: Actor) {
  requireRole(await requireActor(db, identity), ["HRMgr"]);
  return suppliers.listSuppliers(db);
}

export async function createSupplier(db: Database, identity: Actor, input: unknown) {
  const parsed = createSupplierSchema.safeParse(input);
  if (!parsed.success) throw new AppError("INVALID_INPUT", 422);
  try {
    return await inTransaction(db, async tx => {
      const actor = await requireActor(tx, identity);
      requireRole(actor, ["HRMgr"]);
      const name = parsed.data.name.replace(/\s+/g, " ");
      const websiteUrl = parsed.data.website_url ?? null;
      const restored = await suppliers.restoreSupplier(tx, name, websiteUrl);
      const supplier = restored ?? await suppliers.createSupplier(tx, { name, website_url: websiteUrl });
      await writeAudit(tx, actor.user_id, { action: restored ? "SupplierRestored" : "SupplierCreated", record_id: supplier.supplier_id });
      return supplier;
    });
  } catch (error) {
    if (isUniqueConflict(error)) throw new AppError("RESOURCE_CONFLICT", 409);
    throw error;
  }
}

export async function removeSupplier(db: Database, identity: Actor, supplierId: number, now = new Date()) {
  if (!Number.isSafeInteger(supplierId) || supplierId < 1 || supplierId > 2147483647) throw new AppError("INVALID_INPUT", 422);
  requireRole(await requireActor(db, identity), ["HRMgr"]);
  return inTransaction(db, async tx => {
    const row = await suppliers.lockSupplierForRemoval(tx, supplierId);
    const actor = await requireActor(tx, identity);
    requireRole(actor, ["HRMgr"]);
    if (!row) throw new AppError("NOT_FOUND", 404);
    if (row.deleted_at) return { supplier_id: supplierId, deleted_at: row.deleted_at.toISOString() };
    if (await suppliers.supplierHasOpenReceipts(tx, supplierId)) throw new AppError("RESOURCE_CONFLICT", 409);
    await suppliers.markSupplierDeleted(tx, supplierId, now);
    await writeAudit(tx, actor.user_id, { action: "SupplierDeleted", record_id: supplierId });
    return { supplier_id: supplierId, deleted_at: now.toISOString() };
  });
}

export const supplierService = bindDb({ listSuppliers, createSupplier, removeSupplier });
