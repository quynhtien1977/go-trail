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
  type SupplyImportResult,
  type SupplyItemDto,
  type SupplyTransactionDto,
} from "@/schemas/inventory";
import type { Page } from "@/schemas/catalog";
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
    const existing = await inventory.findSupplyItemByName(tx, data.name);
    if (existing) throw new AppError("RESOURCE_CONFLICT", 409);

    let created;
    try {
      created = await inventory.createSupplyItem(tx, data);
    } catch (error) {
      if (inventory.isUniqueConflict(error)) throw new AppError("RESOURCE_CONFLICT", 409);
      throw error;
    }
    await writeAudit(tx, actor.user_id, {
      action: "SupplyItemCreated",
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
    const current = await inventory.lockSupplyItem(tx, itemId);
    if (!current) throw new AppError("NOT_FOUND", 404);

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

export async function readSupplyItem(db: Database, identity: Actor, itemId: number): Promise<SupplyItemDto> {
  assertId(itemId);
  await staffReader(db, identity);
  const item = await inventory.findSupplyItem(db, itemId);
  if (!item) throw new AppError("NOT_FOUND", 404);
  const onHand = await inventory.getItemStock(db, itemId);
  return itemDto(item, onHand);
}

export async function listSupplyItems(db: Database, identity: Actor, input: unknown = {}): Promise<Page<SupplyItemDto>> {
  const query = parse(supplyItemQuerySchema, input);
  await staffReader(db, identity);
  const { items, totalItems } = await inventory.pageSupplyItems(db, query);
  return {
    items: items.map((i) => itemDto(i, i.on_hand)),
    pagination: {
      page: query.page,
      pageSize: query.pageSize,
      totalItems,
      totalPages: Math.ceil(totalItems / query.pageSize),
    },
  };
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

// All-or-nothing: one invalid row rejects the file. Names already in the catalog are skipped and reported, so a repeated
// import changes nothing. New items start at zero stock; quantities enter through an approved stock receipt.
export async function importSupplyItems(db: Database, identity: Actor, input: unknown): Promise<SupplyImportResult> {
  const { rows } = parse(supplyImportSchema, input);
  if (new Set(rows.map((row) => supplyNameKey(row.name))).size !== rows.length) throw new AppError("INVALID_INPUT", 422);
  return inTransaction(db, async (tx) => {
    await inventory.lockSupplyImport(tx);
    const actor = await hrOrAdmin(tx, identity);
    const taken = new Set((await inventory.listSupplyNames(tx)).map(supplyNameKey));
    const fresh = rows.filter((row) => !taken.has(supplyNameKey(row.name)));
    const created = fresh.length ? await inventory.insertSupplyItems(tx, fresh) : [];
    await writeAudits(tx, actor.user_id, created.map((item) => ({ action: "SupplyItemCreated", record_id: item.item_id })));
    const names = new Set(created.map((item) => item.name));
    return { created: created.length, skipped: rows.filter((row) => !names.has(row.name)).map((row) => row.name) };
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
  readSupplyItem,
  listSupplyItems,
  exportSupplyItems,
  importSupplyItems,
});
