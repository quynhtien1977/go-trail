import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { StockReceiptCounts, StockReceiptFields, StockReceiptStatus } from "@/schemas/stock-receipt";
import type { DataClient, Transaction } from "./database";

const includePeople = {
  author: { select: { full_name: true } }, reviewer: { select: { full_name: true } },
} as const;
const includeDetail = {
  ...includePeople,
  lines: { orderBy: { item_id: "asc" } },
} satisfies Prisma.StockReceiptInclude;

type ReceiptLineInput = StockReceiptFields["lines"][number] & { item_name: string; unit: string };
export type ReceiptDraft = Omit<StockReceiptFields, "invoice_date" | "lines"> & {
  supplier_key: string | null; invoice_key: string | null; invoice_date: Date | null; lines: ReceiptLineInput[];
};

export function lockReceiptItems(tx: Transaction, ids: number[]) {
  return tx.$queryRaw<{ item_id: number; name: string; unit: string }[]>`
    SELECT item_id, name, unit FROM supply_items
    WHERE item_id = ANY(${ids}::int[]) AND is_active AND deleted_at IS NULL
    ORDER BY item_id FOR SHARE
  `;
}

export async function pageStockReceipts(db: DataClient, options: { page: number; size: number; owner?: number; status?: StockReceiptStatus; supplierId?: number }) {
  const scope = { deleted_at: null, author_id: options.owner, supplier_id: options.supplierId };
  const where = { ...scope, status: options.status };
  const rows = await db.stockReceipt.findMany({ where, include: includePeople,
    orderBy: { receipt_id: "desc" }, skip: (options.page - 1) * options.size, take: options.size });
  const counts = await db.stockReceipt.groupBy({ by: ["status"], where: scope, _count: { _all: true } });
  const summary: StockReceiptCounts = { Draft: 0, Pending: 0, Returned: 0, Posted: 0 };
  for (const count of counts) summary[count.status] = count._count._all;
  const total = options.status ? summary[options.status] : Object.values(summary).reduce((sum, count) => sum + count, 0);
  return { rows, total, summary };
}

export async function pageLegacyReceipts(db: DataClient, options: { page: number; size: number; owner?: number }) {
  const where = { txn_type: "Receive" as const, receipt_line_id: null, created_by_user_id: options.owner };
  const rows = await db.supplyTransaction.findMany({ where, orderBy: { txn_id: "desc" },
    select: { txn_id: true, quantity: true, unit_cost: true, note: true, created_at: true, item: { select: { name: true, unit: true } } },
    skip: (options.page - 1) * options.size, take: options.size });
  return { rows, total: await db.supplyTransaction.count({ where }) };
}

export function findStockReceipt(db: DataClient, receiptId: number) {
  return db.stockReceipt.findUnique({ where: { receipt_id: receiptId }, include: includeDetail });
}

export async function lockStockReceipt(tx: Transaction, receiptId: number) {
  await tx.$queryRaw`SELECT receipt_id FROM stock_receipts WHERE receipt_id = ${receiptId} FOR UPDATE`;
  return findStockReceipt(tx, receiptId);
}

export async function lockReceiptSubmissionKey(tx: Transaction, key: string) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"stock-receipt:" + key}, 0))::text`;
  return tx.stockReceipt.findUnique({ where: { idempotency_key: key }, include: includeDetail });
}

export function createStockReceipt(tx: Transaction, draft: ReceiptDraft, authorId: number, key: string) {
  const { lines, ...fields } = draft;
  return tx.stockReceipt.create({ data: { ...fields, author_id: authorId, idempotency_key: key,
    lines: { create: lines } }, include: includeDetail });
}

export async function replaceStockReceiptDraft(tx: Transaction, receiptId: number, draft: ReceiptDraft) {
  const { lines, ...fields } = draft;
  await tx.stockReceiptLine.deleteMany({ where: { receipt_id: receiptId } });
  return tx.stockReceipt.update({ where: { receipt_id: receiptId }, data: {
    ...fields, version: { increment: 1 }, lines: { create: lines },
  }, include: includeDetail });
}

export function setReceiptStatus(tx: Transaction, receiptId: number, status: StockReceiptStatus, review?: {
  reviewerId: number; reason?: string; postedAt?: Date;
}) {
  return tx.stockReceipt.update({ where: { receipt_id: receiptId }, data: {
    status, version: { increment: 1 }, reviewer_id: review?.reviewerId ?? null,
    review_note: review?.reason ?? null, posted_at: review?.postedAt ?? null,
    simulated_paid_at: status === "Posted" ? review?.postedAt ?? null : null,
  }, include: includeDetail });
}

export function markReceiptDraftDeleted(tx: Transaction, receiptId: number, now: Date) {
  return tx.stockReceipt.update({ where: { receipt_id: receiptId },
    data: { deleted_at: now, invoice_key: null, version: { increment: 1 } } });
}
