import "server-only";
import type { DataClient } from "./database";

export function listSuppliers(db: DataClient) {
  return db.supplier.findMany({ where: { is_active: true }, orderBy: [{ name: "asc" }, { supplier_id: "asc" }],
    select: { supplier_id: true, name: true, website_url: true } });
}

export function findSupplier(db: DataClient, supplierId: number) {
  return db.supplier.findUnique({ where: { supplier_id: supplierId },
    select: { supplier_id: true, name: true, is_active: true } });
}

export function createSupplier(db: DataClient, data: { name: string; website_url: string | null }) {
  return db.supplier.create({ data, select: { supplier_id: true, name: true, website_url: true } });
}
