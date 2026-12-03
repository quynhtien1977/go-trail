import "server-only";
import { formatVietnamDateTime, formatVnd } from "@/lib/catalog-client";
import type { Page } from "@/schemas/catalog";
import { bulkTripPromotionSchema, promotionQuerySchema, tripPromotionPatchSchema, type PromotionRow, type TripPromotionDto } from "@/schemas/promotions";
import { requireActor, requireRole, type Actor } from "@/server/auth/authorization";
import { AppError } from "@/server/errors";
import { inTransaction, type Database } from "@/server/repositories/database";
import { lockTripPromotion, lockTripPromotions, readPromotionPage, readTripPromotion, writeTripPromotion, type PromotionSource } from "@/server/repositories/promotions";
import { readFarePolicy } from "./fare-pricing";
import { writeAudit } from "@/server/audit";
import { routeSalePrice } from "@/lib/route-sale-price";
import { bindDb } from "./bind-db";

function date(value: Date) {
  return formatVietnamDateTime(value.toISOString(), { dateStyle: "short", timeStyle: "short" });
}

function period(start: Date | null, end: Date | null) {
  if (start && end) return `${date(start)} – ${date(end)}`;
  if (start) return `Từ ${date(start)}`;
  if (end) return `Đến ${date(end)}`;
  return "Không giới hạn thời gian";
}

function promotionRow(source: PromotionSource): PromotionRow {
  const { id, type, status, editable } = source;
  const shared = { id, type, status, editable, period: period(source.starts_at, source.ends_at) };
  if (source.type === "voucher") {
    const { kind, value, paid, held } = source.data;
    const amount = kind === "percent" ? `${value}%` : formatVnd(value);
    return { ...shared, title: source.name, scope: source.scope,
      detail: `Giảm ${amount} · Đã dùng ${paid} · Đang giữ ${held}` };
  }
  const scope = source.scope;
  if (source.type === "group") {
    return { ...shared, scope, title: source.name, detail: `Từ ${source.data.min_seats} ghế giảm ${source.data.percent}%` };
  }
  const { regular, price, percent } = source.data;
  return { ...shared, scope, title: source.name, detail: `${percent ? `Giảm ${percent}% · ` : ""}${formatVnd(regular)} → ${formatVnd(price)}` };
}

export async function listPromotions(db: Database, identity: Actor, input: unknown = {}, at = new Date()): Promise<Page<PromotionRow>> {
  return inTransaction(db, async tx => {
    requireRole(await requireActor(tx, identity), ["Admin"]);
    const parsed = promotionQuerySchema.safeParse(input);
    if (!parsed.success) throw new AppError("INVALID_INPUT", 422);
    const query = parsed.data;
    const results = await readPromotionPage(tx, query, at);
    const totalItems = results[0]?.total ?? 0;
    return {
      items: results.flatMap(source => source.id === null ? [] : [promotionRow(source)]),
      pagination: { page: query.page, pageSize: query.pageSize, totalItems, totalPages: Math.ceil(totalItems / query.pageSize) },
    };
  }, { isolationLevel: "RepeatableRead" });
}

function tripPromotionDto(row: NonNullable<Awaited<ReturnType<typeof readTripPromotion>>>): TripPromotionDto {
  const { base_price, fare_policy, ...trip } = row;
  const policy = readFarePolicy(fare_policy);
  return { ...trip, base_price: base_price.toFixed(0), ...(policy ? { fare_policy: policy } : {}) };
}

export async function getTripPromotion(db: Database, identity: Actor, tripId: number) {
  requireRole(await requireActor(db, identity), ["Admin"]);
  const row = await readTripPromotion(db, tripId);
  if (!row) throw new AppError("NOT_FOUND", 404);
  return tripPromotionDto(row);
}

export async function patchTripPromotion(db: Database, identity: Actor, tripId: number, input: unknown) {
  const parsed = tripPromotionPatchSchema.safeParse(input);
  if (!parsed.success) throw new AppError("INVALID_INPUT", 422);
  const { base_price, fare_sale, fare_tiers } = parsed.data;
  return inTransaction(db, async tx => {
    const actor = await requireActor(tx, identity);
    requireRole(actor, ["Admin"]);
    const row = await lockTripPromotion(tx, tripId);
    if (!row) throw new AppError("NOT_FOUND", 404);
    if (!row.is_active) throw new AppError("RESOURCE_CONFLICT", 409);
    const existing = readFarePolicy(row.fare_policy);
    const regular = base_price ?? row.base_price.toFixed(0);
    const sale = fare_sale === undefined ? existing?.sale ?? null : fare_sale;
    const tiers = fare_tiers ?? existing?.tiers ?? [];
    if ((base_price !== undefined || fare_sale !== undefined) && sale && !routeSalePrice(regular, sale)) {
      throw new AppError("INVALID_INPUT", 422);
    }
    const updated = await writeTripPromotion(tx, tripId, regular, sale || tiers.length ? { sale, tiers } : null);
    if (regular !== row.base_price.toFixed(0)) {
      await writeAudit(tx, actor.user_id, { action: "TripPriceChanged", record_id: tripId, from: row.base_price.toFixed(0), to: regular });
    }
    if (fare_sale !== undefined || fare_tiers !== undefined) {
      await writeAudit(tx, actor.user_id, { action: "TripPromotionChanged", record_id: tripId });
    }
    return tripPromotionDto(updated);
  });
}

export async function applyTripPromotions(db: Database, identity: Actor, input: unknown) {
  const parsed = bulkTripPromotionSchema.safeParse(input);
  if (!parsed.success) throw new AppError("INVALID_INPUT", 422);
  const batch = parsed.data;
  return inTransaction(db, async tx => {
    const actor = await requireActor(tx, identity);
    requireRole(actor, ["Admin"]);
    const rows = await lockTripPromotions(tx, batch.trip_ids);
    if (rows.length !== batch.trip_ids.length) throw new AppError("NOT_FOUND", 404);
    if (rows.some(row => !row.is_active)) throw new AppError("RESOURCE_CONFLICT", 409);
    if (batch.kind === "sale" && rows.some(row => !routeSalePrice(row.base_price.toFixed(0), batch.fare_sale))) {
      throw new AppError("INVALID_INPUT", 422);
    }
    for (const row of rows) {
      const existing = readFarePolicy(row.fare_policy);
      const sale = batch.kind === "sale" ? batch.fare_sale : existing?.sale ?? null;
      const tiers = batch.kind === "group" ? batch.fare_tiers : existing?.tiers ?? [];
      await writeTripPromotion(tx, row.trip_id, row.base_price.toFixed(0), { sale, tiers });
      await writeAudit(tx, actor.user_id, { action: "TripPromotionChanged", record_id: row.trip_id });
    }
    return { applied: rows.length };
  }, { timeout: 15000 });
}

export const promotionService = bindDb({ listPromotions, getTripPromotion, patchTripPromotion, applyTripPromotions });
