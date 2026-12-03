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
      const supplier = await suppliers.createSupplier(tx, {
        name: parsed.data.name.replace(/\s+/g, " "), website_url: parsed.data.website_url ?? null,
      });
      await writeAudit(tx, actor.user_id, { action: "SupplierCreated", record_id: supplier.supplier_id });
      return supplier;
    });
  } catch (error) {
    if (isUniqueConflict(error)) throw new AppError("RESOURCE_CONFLICT", 409);
    throw error;
  }
}

export const supplierService = bindDb({ listSuppliers, createSupplier });
