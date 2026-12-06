import "server-only";
import type { z } from "zod";
import { inTransaction, type Database } from "@/server/repositories/database";
import * as inventory from "@/server/repositories/inventory";
import {
  createSupplyItemSchema,
  updateSupplyItemSchema,
  receiveSupplySchema,
  supplyExportSchema,
  supplyImportSchema,
  supplyItemQuerySchema,
  supplyNameKey,
  type SupplyImportResult, type SupplyImportRow, type SupplyItemPage,
  type SupplyItemDto,
  type SupplyTransactionDto,
} from "@/schemas/inventory";
import { exportRowLimit } from "@/schemas/data-transfer";
import { requireActor, requireRole, type Actor, type AuthDatabase } from "@/server/auth/authorization";
import { writeAudit, writeAudits } from "@/server/audit";
import { AppError } from "@/server/errors";
import { bindDb } from "./bind-db";

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new AppError("INVALID_INPUT", 422);
  return parsed.data;
}

function assertId(id: number) {
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) throw new AppError("INVALID_INPUT", 422);
}

function assertSupplyUnit(current: string, requested: string | undefined) {
  if (requested !== undefined && requested !== current) throw new AppError("SUPPLY_UNIT_IMMUTABLE", 409);
}

function itemDto(item: { item_id: number; name: string; category: string; unit: string; unit_price: { toFixed(digits: number): string } | null; image_url: string | null; is_active: boolean; low_stock_threshold: number | null; created_at: Date }, onHand: number): SupplyItemDto {
  return {
    item_id: item.item_id,
    name: item.name,
    category: item.category as SupplyItemDto["category"],
    unit: item.unit,
    unit_price: item.unit_price?.toFixed(0) ?? null,
    image_url: item.image_url,
    is_active: item.is_active,
    on_hand: onHand,
    low_stock_threshold: item.low_stock_threshold,
    created_at: item.created_at.toISOString(),
  };
}

function txnDto(txn: { txn_id: number; item_id: number; txn_type: string; quantity: number; unit_cost: { toFixed(digits: number): string } | null; departure_id: number | null; created_by_user_id: number; idempotency_key: string; note: string | null; created_at: Date }): SupplyTransactionDto {
  return {
    txn_id: txn.txn_id,
    item_id: txn.item_id,
    txn_type: txn.txn_type as SupplyTransactionDto["txn_type"],
    quantity: txn.quantity,
    ...(txn.unit_cost == null ? {} : { unit_cost: txn.unit_cost.toFixed(0) }),
    departure_id: txn.departure_id,
    created_by_user_id: txn.created_by_user_id,
    idempotency_key: txn.idempotency_key,
    note: txn.note,
    created_at: txn.created_at.toISOString(),
  };
}

async function hrOrAdmin(db: AuthDatabase, identity: Actor) {
  const actor = await requireActor(db, identity);
  requireRole(actor, ["HRMgr"]);
  return actor;
}

// PRD 3.2/7.12: the whole catalog and stock belong to HRMgr/Admin. RouteMgr and Leader read only the supplies issued
// to departures they are responsible for or assigned to, which arrives with I03 (issue to departure).
async function staffReader(db: AuthDatabase, identity: Actor) {
  const actor = await requireActor(db, identity);
  requireRole(actor, ["HRMgr"]);
  return actor;
}

export async function createSupplyItem(db: Database, identity: Actor, input: unknown): Promise<SupplyItemDto> {
  const data = parse(createSupplyItemSchema, input);
  return inTransaction(db, async (tx) => {
    const actor = await hrOrAdmin(tx, identity);
    await inventory.lockSupplyImport(tx);
    const existing = await inventory.findSupplyItemByName(tx, data.name);
    if (existing && !existing.deleted_at) throw new AppError("RESOURCE_CONFLICT", 409);
    if (existing) assertSupplyUnit(existing.unit, data.unit);

    let created;
    try {
      created = existing ? await inventory.updateSupplyItem(tx, existing.item_id, {
        ...data, unit_price: data.unit_price ?? null, low_stock_threshold: data.low_stock_threshold ?? null,
        image_url: data.image_url ?? null, is_active: true, deleted_at: null,
      }) : await inventory.createSupplyItem(tx, data);
    } catch (error) {
      if (inventory.isUniqueConflict(error)) throw new AppError("RESOURCE_CONFLICT", 409);
      throw error;
    }
    await writeAudit(tx, actor.user_id, {
      action: existing ? "SupplyItemRestored" : "SupplyItemCreated",
      record_id: created.item_id,
    });
    return itemDto(created, 0);
  });
}

export async function updateSupplyItem(db: Database, identity: Actor, itemId: number, input: unknown): Promise<SupplyItemDto> {
  assertId(itemId);
  const data = parse(updateSupplyItemSchema, input);
  return inTransaction(db, async (tx) => {
    const actor = await hrOrAdmin(tx, identity);
    await inventory.lockSupplyImport(tx);
    const current = await inventory.lockSupplyItem(tx, itemId);
    if (!current || current.deleted_at) throw new AppError("NOT_FOUND", 404);
    assertSupplyUnit(current.unit, data.unit);

    if (data.name && data.name !== current.name) {
      const existing = await inventory.findSupplyItemByName(tx, data.name);
      if (existing && existing.item_id !== itemId) throw new AppError("RESOURCE_CONFLICT", 409);
    }

    let updated;
    try {
      updated = await inventory.updateSupplyItem(tx, itemId, data);
    } catch (error) {
      if (inventory.isUniqueConflict(error)) throw new AppError("RESOURCE_CONFLICT", 409);
      throw error;
    }
    await writeAudit(tx, actor.user_id, {
      action: "SupplyItemUpdated",
      record_id: itemId,
    });
    const onHand = await inventory.getItemStock(tx, itemId);
    return itemDto(updated, onHand);
  });
}

export async function removeSupplyItem(db: Database, identity: Actor, itemId: number, now = new Date()) {
  assertId(itemId);
  await hrOrAdmin(db, identity);
  return inTransaction(db, async tx => {
    await inventory.lockSupplyImport(tx);
    const item = await inventory.lockSupplyItem(tx, itemId);
    const actor = await hrOrAdmin(tx, identity);
    if (!item) throw new AppError("NOT_FOUND", 404);
    if (item.deleted_at) return { item_id: itemId, deleted_at: item.deleted_at.toISOString() };
    if (await inventory.hasCurrentItemReferences(tx, itemId)) throw new AppError("RESOURCE_CONFLICT", 409);
    await inventory.updateSupplyItem(tx, itemId, { deleted_at: now, is_active: false });
    await writeAudit(tx, actor.user_id, { action: "SupplyItemDeleted", record_id: itemId });
    return { item_id: itemId, deleted_at: now.toISOString() };
  });
}

export async function readSupplyItem(db: Database, identity: Actor, itemId: number): Promise<SupplyItemDto> {
  assertId(itemId);
  await staffReader(db, identity);
  const item = await inventory.findSupplyItem(db, itemId);
  if (!item || item.deleted_at) throw new AppError("NOT_FOUND", 404);
  const onHand = await inventory.getItemStock(db, itemId);
  return itemDto(item, onHand);
}

export async function listSupplyItems(db: Database, identity: Actor, input: unknown = {}): Promise<SupplyItemPage> {
  const query = parse(supplyItemQuerySchema, input);
  return inTransaction(db, async tx => {
    await staffReader(tx, identity);
    const { items, totalItems } = await inventory.pageSupplyItems(tx, query);
    return {
      items: items.map(i => itemDto(i, i.on_hand)),
      pagination: { page: query.page, pageSize: query.pageSize, totalItems, totalPages: Math.ceil(totalItems / query.pageSize) },
      ...(query.include_summary && { summary: await inventory.supplyStockSummary(tx, query.category) }),
    };
  }, { isolationLevel: "RepeatableRead" });
}

export async function exportSupplyItems(db: Database, identity: Actor, input: unknown): Promise<SupplyItemDto[]> {
  const query = parse(supplyExportSchema, input);
  return inTransaction(db, async (tx) => {
    await staffReader(tx, identity);
    const items = await inventory.selectSupplyExport(tx, query, exportRowLimit + 1);
    if (items.length > exportRowLimit) throw new AppError("EXPORT_TOO_LARGE", 422);
    return items.map((item) => itemDto(item, item.on_hand));
  }, { isolationLevel: "RepeatableRead" });
}

// A deleted item without stock history can return to the catalog under its original ID. A repeated import skips those rows.
export async function importSupplyItems(db: Database, identity: Actor, input: unknown): Promise<SupplyImportResult> {
  const { rows } = parse(supplyImportSchema, input);
  if (new Set(rows.map((row) => supplyNameKey(row.name))).size !== rows.length) throw new AppError("INVALID_INPUT", 422);
  return inTransaction(db, async (tx) => {
    await inventory.lockSupplyImport(tx);
    const actor = await hrOrAdmin(tx, identity);
    const taken = new Set<string>();
    const deleted = new Map<string, { item_id: number; unit: string }>();
    for (const item of await inventory.listSupplyIdentity(tx)) {
      const key = supplyNameKey(item.name);
      if (item.deleted_at) deleted.set(key, { item_id: item.item_id, unit: item.unit });
      else taken.add(key);
    }
    const fresh: SupplyImportRow[] = [];
    const toRestore: (SupplyImportRow & { item_id: number })[] = [];
    for (const row of rows) {
      const key = supplyNameKey(row.name);
      if (taken.has(key)) continue;
      const existing = deleted.get(key);
      if (existing) {
        assertSupplyUnit(existing.unit, row.unit);
        toRestore.push({ ...row, item_id: existing.item_id });
      }
      else fresh.push(row);
    }
    const created = fresh.length ? await inventory.insertSupplyItems(tx, fresh) : [];
    const restored = toRestore.length ? await inventory.restoreSupplyItems(tx, toRestore) : [];
    await writeAudits(tx, actor.user_id, [
      ...created.map(item => ({ action: "SupplyItemCreated" as const, record_id: item.item_id })),
      ...restored.map(item => ({ action: "SupplyItemRestored" as const, record_id: item.item_id })),
    ]);
    const names = new Set([...created, ...restored].map(item => supplyNameKey(item.name)));
    return { created: created.length, ...(restored.length && { restored: restored.length }),
      skipped: rows.filter(row => !names.has(supplyNameKey(row.name))).map(row => row.name) };
  });
}

// A retried receipt (same idempotency key and payload) returns the first transaction instead of adding stock twice.
// The key is checked after the item lock: a concurrent retry of the same receipt waits on that lock and then sees the
// committed row. Postgres aborts the transaction on a unique violation, so the P2002 path never queries again; it can
// only be the same key reused for another item (a different lock), which is a conflict.
function sameReceipt(row: Parameters<typeof txnDto>[0], data: { item_id: number; quantity: number; note?: string | null; unit_cost?: string | null }) {
  return row.item_id === data.item_id && row.quantity === data.quantity && row.txn_type === "Receive"
    && (row.note ?? null) === (data.note?.trim() || null)
    && (row.unit_cost?.toFixed(0) ?? null) === (data.unit_cost ?? null);
}

export async function receiveSupply(db: Database, identity: Actor, input: unknown): Promise<SupplyTransactionDto> {
  const data = parse(receiveSupplySchema, input);
  return inTransaction(db, async (tx) => {
    const actor = await hrOrAdmin(tx, identity);
    const item = await inventory.lockSupplyItem(tx, data.item_id);
    if (!item) throw new AppError("NOT_FOUND", 404);
    const existing = await inventory.findSupplyTransactionByKey(tx, data.idempotency_key);
    if (existing) {
      if (sameReceipt(existing, data)) return txnDto(existing);
      throw new AppError("RESOURCE_CONFLICT", 409);
    }
    if (!item.is_active) throw new AppError("RESOURCE_CONFLICT", 409);

    let created;
    try {
      created = await inventory.insertSupplyTransaction(tx, {
        item_id: data.item_id,
        txn_type: "Receive",
        quantity: data.quantity,
        unit_cost: data.unit_cost,
        departure_id: null,
        created_by_user_id: actor.user_id,
        idempotency_key: data.idempotency_key,
        note: data.note?.trim() || null,
      });
    } catch (error) {
      if (inventory.isUniqueConflict(error)) throw new AppError("RESOURCE_CONFLICT", 409);
      throw error;
    }

    await writeAudit(tx, actor.user_id, {
      action: "SupplyReceived",
      record_id: created.txn_id,
      item_id: data.item_id,
      quantity: data.quantity,
    });
    if (data.unit_cost != null) {
      await writeAudit(tx, actor.user_id, { action: "MoneyRecorded", table_name: "supply_transactions",
        record_id: created.txn_id, amount: (BigInt(data.unit_cost) * BigInt(data.quantity)).toString() });
    }

    return txnDto(created);
  });
}

export const inventoryService = bindDb({
  createSupplyItem,
  updateSupplyItem,
  removeSupplyItem,
  readSupplyItem,
  listSupplyItems,
  exportSupplyItems,
  importSupplyItems,
});
