import "server-only";
import type { z } from "zod";
import {
  createStockReceiptSchema, updateStockReceiptSchema, stockReceiptActionSchema, stockReceiptListSchema,
  type StockReceiptDetail, type StockReceiptFields, type StockReceiptList, type StockReceiptSummary,
} from "@/schemas/stock-receipt";
import { requireActor, requireRole, type Actor } from "@/server/auth/authorization";
import { writeAudit } from "@/server/audit";
import { AppError } from "@/server/errors";
import { inTransaction, type Database, type Transaction } from "@/server/repositories/database";
import { insertSupplyTransaction, isUniqueConflict, lockSupplyItem, updateSupplyItem } from "@/server/repositories/inventory";
import { lockUser } from "@/server/repositories/departures";
import * as receipts from "@/server/repositories/stock-receipts";
import { lockSupplierForReceipt } from "@/server/repositories/suppliers";
import { bindDb } from "./bind-db";

const maxAmount = BigInt("99999999999999");
const localDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" });
const pageSize = 20;
type StockReceipt = NonNullable<Awaited<ReturnType<typeof receipts.findStockReceipt>>>;

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new AppError("INVALID_INPUT", 422);
  return result.data;
}

function toSummary(row: Omit<StockReceipt, "lines">): StockReceiptSummary {
  return { receipt_id: row.receipt_id, status: row.status, supplier_id: row.supplier_id, supplier_name: row.supplier_name,
    invoice_number: row.invoice_number, invoice_date: row.invoice_date?.toISOString().slice(0, 10) ?? null,
    invoice_total: row.invoice_total.toFixed(0), author_name: row.author.full_name,
    created_at: row.created_at.toISOString() };
}

function toDetail(row: StockReceipt): StockReceiptDetail {
  return { ...toSummary(row), version: row.version, supplier_tax_id: row.supplier_tax_id, note: row.note,
    adjustment: row.adjustment.toFixed(0), reviewer_name: row.reviewer?.full_name ?? null,
    review_note: row.review_note, posted_at: row.posted_at?.toISOString() ?? null,
    simulated_paid_at: row.simulated_paid_at?.toISOString() ?? null,
    lines: row.lines.map(({ item_id, item_name, unit, quantity, unit_cost }) => ({
      item_id, item_name, unit, quantity, unit_cost: unit_cost.toFixed(0),
    })) };
}

function scopedReceipt(row: StockReceipt | null, actor: Actor, includeDeleted = false) {
  if (!row || (row.deleted_at && !includeDeleted) || (actor.role !== "Admin" && row.author_id !== actor.user_id)) {
    throw new AppError("NOT_FOUND", 404);
  }
  return row;
}

function onlyWarehouse(actor: Actor) {
  if (actor.role !== "HRMgr") throw new AppError("FORBIDDEN", 403);
}

function canonical(value: string) {
  return value.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
}

function normalizedDraft(input: StockReceiptFields) {
  return { ...input, supplier_id: input.supplier_id ?? null, supplier_name: input.supplier_name?.replace(/\s+/g, " ") ?? null,
    supplier_tax_id: input.supplier_tax_id?.toUpperCase() ?? null,
    invoice_number: input.invoice_number ?? null, invoice_date: input.invoice_date ?? null, note: input.note || null,
    lines: [...input.lines].sort((left, right) => left.item_id - right.item_id) };
}

async function prepareDraft(tx: Transaction, data: StockReceiptFields): Promise<receipts.ReceiptDraft> {
  const supplier = data.supplier_id ? await lockSupplierForReceipt(tx, data.supplier_id) : null;
  if (data.supplier_id && !supplier) throw new AppError("RESOURCE_CONFLICT", 409);
  const supplierName = supplier?.name ?? data.supplier_name ?? null;
  const itemIds = data.lines.map(line => line.item_id);
  if (new Set(itemIds).size !== itemIds.length) throw new AppError("INVALID_INPUT", 422);
  let subtotal = BigInt(0);
  for (const line of data.lines) {
    const lineTotal = BigInt(line.unit_cost) * BigInt(line.quantity);
    if (lineTotal > maxAmount) throw new AppError("INVALID_INPUT", 422);
    subtotal += lineTotal;
  }
  if (subtotal + BigInt(data.adjustment) !== BigInt(data.invoice_total)) throw new AppError("INVALID_INPUT", 422);
  const items = new Map((await receipts.lockReceiptItems(tx, itemIds)).map(item => [item.item_id, item]));
  const lines = data.lines.map(line => {
    const item = items.get(line.item_id);
    if (!item) throw new AppError("INVALID_INPUT", 422);
    return { ...line, item_name: item.name, unit: item.unit };
  });
  return { ...data, supplier_name: supplierName, invoice_date: data.invoice_date ? new Date(data.invoice_date + "T00:00:00Z") : null,
    supplier_key: data.supplier_tax_id ? "tax:" + canonical(data.supplier_tax_id)
      : supplierName ? "name:" + canonical(supplierName) : null,
    invoice_key: data.invoice_number ? canonical(data.invoice_number).replace(/\s/g, "") : null, lines };
}

function draftMatches(row: StockReceipt, data: StockReceiptFields) {
  const detail = toDetail(row);
  return detail.supplier_id === data.supplier_id && (data.supplier_id != null || detail.supplier_name === data.supplier_name) &&
    detail.supplier_tax_id === data.supplier_tax_id &&
    detail.invoice_number === data.invoice_number && detail.invoice_date === data.invoice_date &&
    detail.adjustment === data.adjustment && detail.invoice_total === data.invoice_total && detail.note === data.note &&
    detail.lines.length === data.lines.length && detail.lines.every((line, index) => {
      const next = data.lines[index];
      return line.item_id === next.item_id && line.quantity === next.quantity && line.unit_cost === next.unit_cost;
    });
}

function pagination(page: number, totalItems: number) {
  return { page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize) };
}

export async function listStockReceipts(db: Database, identity: Actor, input: unknown): Promise<StockReceiptList> {
  const actor = await requireActor(db, identity);
  requireRole(actor, ["HRMgr"]);
  const query = parse(stockReceiptListSchema, input);
  const scope = { page: query.page, size: pageSize, owner: actor.role === "HRMgr" ? actor.user_id : undefined };
  return inTransaction(db, async tx => {
    if (query.source === "legacy") {
      if (query.status || query.supplier_id) throw new AppError("INVALID_INPUT", 422);
      const { rows, total } = await receipts.pageLegacyReceipts(tx, scope);
      return { source: "legacy", page: { items: rows.map(row => ({ txn_id: row.txn_id, item_name: row.item.name, unit: row.item.unit,
        quantity: row.quantity, unit_cost: row.unit_cost?.toFixed(0) ?? null, note: row.note, created_at: row.created_at.toISOString() })),
        pagination: pagination(query.page, total) } };
    }
    const { rows, total, summary } = await receipts.pageStockReceipts(tx, { ...scope, status: query.status, supplierId: query.supplier_id });
    return { source: "current", summary, page: { items: rows.map(toSummary), pagination: pagination(query.page, total) } };
  }, { isolationLevel: "RepeatableRead" });
}

export async function readStockReceipt(db: Database, identity: Actor, id: number) {
  const actor = await requireActor(db, identity);
  requireRole(actor, ["HRMgr"]);
  return toDetail(scopedReceipt(await receipts.findStockReceipt(db, id), actor));
}

export async function createReceiptDraft(db: Database, identity: Actor, input: unknown) {
  onlyWarehouse(await requireActor(db, identity));
  const { idempotency_key, ...inputFields } = parse(createStockReceiptSchema, input);
  const draft = normalizedDraft(inputFields);
  try {
    return await inTransaction(db, async tx => {
      const previous = await receipts.lockReceiptSubmissionKey(tx, idempotency_key);
      const actor = await requireActor(tx, identity);
      onlyWarehouse(actor);
      if (previous) {
        if (previous.deleted_at || previous.author_id !== actor.user_id || !draftMatches(previous, draft)) throw new AppError("RESOURCE_CONFLICT", 409);
        return toDetail(previous);
      }
      const row = await receipts.createStockReceipt(tx, await prepareDraft(tx, draft), actor.user_id, idempotency_key);
      await writeAudit(tx, actor.user_id, { action: "StockReceiptChanged", record_id: row.receipt_id, change: "created" });
      return toDetail(row);
    });
  } catch (error) {
    if (isUniqueConflict(error)) throw new AppError("RESOURCE_CONFLICT", 409);
    throw error;
  }
}

export async function editReceiptDraft(db: Database, identity: Actor, id: number, input: unknown) {
  onlyWarehouse(await requireActor(db, identity));
  const { version, ...inputFields } = parse(updateStockReceiptSchema, input);
  const draft = normalizedDraft(inputFields);
  try {
    return await inTransaction(db, async tx => {
      const locked = await receipts.lockStockReceipt(tx, id);
      const actor = await requireActor(tx, identity);
      onlyWarehouse(actor);
      const row = scopedReceipt(locked, actor);
      if (row.status !== "Draft" && row.status !== "Returned") throw new AppError("RESOURCE_CONFLICT", 409);
      if (row.version !== version) {
        if (row.version === version + 1 && draftMatches(row, draft)) return toDetail(row);
        throw new AppError("RESOURCE_CONFLICT", 409);
      }
      const changed = await receipts.replaceStockReceiptDraft(tx, id, await prepareDraft(tx, draft));
      await writeAudit(tx, actor.user_id, { action: "StockReceiptChanged", record_id: id, change: "edited" });
      return toDetail(changed);
    });
  } catch (error) {
    if (isUniqueConflict(error)) throw new AppError("RESOURCE_CONFLICT", 409);
    throw error;
  }
}

export async function changeStockReceipt(db: Database, identity: Actor, id: number, input: unknown, now?: Date) {
  const currentActor = await requireActor(db, identity);
  requireRole(currentActor, ["HRMgr"]);
  const command = parse(stockReceiptActionSchema, input);
  const allowed = command.action === "submit" ? onlyWarehouse : (actor: Actor) => requireRole(actor, ["Admin"]);
  allowed(currentActor);
  return inTransaction(db, async tx => {
    const locked = await receipts.lockStockReceipt(tx, id);
    const actor = await requireActor(tx, identity);
    allowed(actor);
    const row = scopedReceipt(locked, actor);
    if (command.action !== "submit" && row.author_id === actor.user_id) throw new AppError("FORBIDDEN", 403);
    const target = { submit: "Pending", approve: "Posted", return: "Returned" }[command.action] as "Pending" | "Posted" | "Returned";
    const matchingReview = command.action === "submit" || (row.reviewer_id === actor.user_id &&
      (command.action !== "return" || row.review_note === command.reason));
    if (row.status === target && matchingReview && row.version === command.version + 1) return toDetail(row);
    if (row.version !== command.version) throw new AppError("RESOURCE_CONFLICT", 409);

    if (command.action === "submit") {
      if (row.status !== "Draft" && row.status !== "Returned") throw new AppError("RESOURCE_CONFLICT", 409);
      if (row.invoice_date && row.invoice_date.toISOString().slice(0, 10) > localDate.format(now ?? new Date())) throw new AppError("INVALID_INPUT", 422);
      const updated = await receipts.setReceiptStatus(tx, id, "Pending");
      await writeAudit(tx, actor.user_id, { action: "StockReceiptChanged", record_id: id, change: "submitted" });
      return toDetail(updated);
    }
    if (row.status !== "Pending") throw new AppError("RESOURCE_CONFLICT", 409);
    if (command.action === "return") {
      const updated = await receipts.setReceiptStatus(tx, id, "Returned", { reviewerId: actor.user_id, reason: command.reason });
      await writeAudit(tx, actor.user_id, { action: "StockReceiptChanged", record_id: id, change: "returned" });
      return toDetail(updated);
    }

    // Items are read in item_id order so approvals acquire the shared inventory locks consistently.
    const previousPrices = new Map<number, string | null>();
    for (const line of row.lines) {
      const item = await lockSupplyItem(tx, line.item_id);
      if (!item?.is_active || item.unit !== line.unit) throw new AppError("RESOURCE_CONFLICT", 409);
      previousPrices.set(line.item_id, item.unit_price?.toFixed(0) ?? null);
    }
    await lockUser(tx, actor.user_id);
    allowed(await requireActor(tx, identity));
    const postedAt = now ?? new Date();
    for (const line of row.lines) {
      if (previousPrices.get(line.item_id) !== line.unit_cost.toFixed(0)) {
        await updateSupplyItem(tx, line.item_id, { unit_price: line.unit_cost });
        await writeAudit(tx, actor.user_id, { action: "SupplyItemUpdated", record_id: line.item_id });
      }
      const txn = await insertSupplyTransaction(tx, { item_id: line.item_id, quantity: line.quantity, unit_cost: line.unit_cost,
        txn_type: "Receive", receipt_line_id: line.line_id, created_by_user_id: actor.user_id,
        idempotency_key: `stock-receipt-${id}-line-${line.line_id}`, created_at: postedAt });
      await writeAudit(tx, actor.user_id, { action: "SupplyReceived", record_id: txn.txn_id, item_id: line.item_id, quantity: line.quantity });
    }
    const updated = await receipts.setReceiptStatus(tx, id, "Posted", { reviewerId: actor.user_id, postedAt });
    await writeAudit(tx, actor.user_id, { action: "StockReceiptChanged", record_id: id, change: "posted" });
    await writeAudit(tx, actor.user_id, { action: "MoneyRecorded", table_name: "stock_receipts", record_id: id, amount: row.invoice_total.toFixed(0) });
    return toDetail(updated);
  });
}

export async function removeStockReceiptDraft(db: Database, identity: Actor, id: number, now = new Date()) {
  if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647) throw new AppError("INVALID_INPUT", 422);
  onlyWarehouse(await requireActor(db, identity));
  return inTransaction(db, async tx => {
    const locked = await receipts.lockStockReceipt(tx, id);
    const actor = await requireActor(tx, identity);
    onlyWarehouse(actor);
    const row = scopedReceipt(locked, actor, true);
    if (row.deleted_at) return { receipt_id: id, deleted_at: row.deleted_at.toISOString() };
    if (row.status !== "Draft") throw new AppError("RESOURCE_CONFLICT", 409);
    await receipts.markReceiptDraftDeleted(tx, id, now);
    await writeAudit(tx, actor.user_id, { action: "StockReceiptChanged", record_id: id, change: "deleted" });
    return { receipt_id: id, deleted_at: now.toISOString() };
  });
}

export const stockReceiptService = bindDb({ listStockReceipts, readStockReceipt, createReceiptDraft, editReceiptDraft, changeStockReceipt, removeStockReceiptDraft });
