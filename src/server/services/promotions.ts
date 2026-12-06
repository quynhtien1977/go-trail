import "server-only";
import { formatVietnamDateTime, formatVnd } from "@/lib/catalog-client";
import type { Page } from "@/schemas/catalog";
import { fareBreakdownSchema, type FarePolicy } from "@/schemas/fare";
import { bulkTripPromotionSchema, promotionDetailQuerySchema, promotionQuerySchema, tripPromotionPatchSchema,
  type CampaignKind, type PromotionDetail, type PromotionRow, type TripApplicableVoucher, type TripPromotionDto } from "@/schemas/promotions";
import { requireActor, requireRole, type Actor } from "@/server/auth/authorization";
import { AppError } from "@/server/errors";
import { inTransaction, type Database } from "@/server/repositories/database";
import { lockTripPromotion, lockTripPromotions, readPromotionPage, readTripPromotion, writeTripPromotion, type PromotionSource } from "@/server/repositories/promotions";
import * as campaigns from "@/server/repositories/promotion-campaigns";
import { findVoucherById, listTripApplicableVouchers, listVoucherUses } from "@/server/repositories/vouchers";
import { readFarePolicy } from "./fare-pricing";
import { campaignWindow, tripCampaignPricing } from "./campaign-pricing";
import { writeAudit } from "@/server/audit";
import { routeSalePrice } from "@/lib/route-sale-price";
import { invoiceStatusAt } from "@/server/invoice-status";
import { bindDb } from "./bind-db";
import { lockUser } from "@/server/repositories/departures";

function date(value: string) {
  return formatVietnamDateTime(value, { dateStyle: "short", timeStyle: "short" });
}

function period(start: string | null, end: string | null) {
  if (start && end) return `${date(start)} – ${date(end)}`;
  if (start) return `Từ ${date(start)}`;
  if (end) return `Đến ${date(end)}`;
  return "Không giới hạn thời gian";
}

function promotionRow(source: PromotionSource): PromotionRow {
  const { id, type, status, editable } = source;
  const shared = { id, source: source.source, type, status, editable, period: period(source.starts_at, source.ends_at),
    starts_at: source.starts_at, ends_at: source.ends_at };
  if (source.type === "voucher") {
    const { kind, value, paid, held, limit } = source.data;
    const amount = kind === "percent" ? `${value}%` : formatVnd(value);
    return { ...shared, title: source.name, scope: source.scope,
      detail: `Giảm ${amount} · Đã dùng ${paid}/${limit} · Đang giữ ${held}` };
  }
  const scope = source.scope;
  if (source.type === "group") {
    return { ...shared, scope, title: source.name, detail: `Từ ${source.data.min_seats} ghế giảm ${source.data.percent}%` };
  }
  const { regular, price, percent } = source.data;
  const detail = regular && price ? `${percent ? `Giảm ${percent}% · ` : ""}${formatVnd(regular)} → ${formatVnd(price)}`
    : percent ? `Giảm ${percent}%` : `Giá ưu đãi ${formatVnd(price ?? "0")}`;
  return { ...shared, scope, title: source.name, detail };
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

const voucherStatusOrder: Record<TripApplicableVoucher["status"], number> = {
  active: 0,
  upcoming: 1,
  paused: 2,
  exhausted: 3,
  expired: 4,
};

export async function getTripPromotion(db: Database, identity: Actor, tripId: number, at = new Date()) {
  return inTransaction(db, async tx => {
    requireRole(await requireActor(tx, identity), ["Admin"]);
    const row = await readTripPromotion(tx, tripId);
    if (!row) throw new AppError("NOT_FOUND", 404);
    const effective = (await tripCampaignPricing(tx, [row], at)).get(tripId)!;
    const vouchersRaw = await listTripApplicableVouchers(tx, tripId);
    const uses = vouchersRaw.length ? await listVoucherUses(tx, at) : [];
    const usesMap = new Map<number, { paid: number; held: number }>();
    for (const use of uses) {
      if (use.voucher_id === null) continue;
      const entry = usesMap.get(use.voucher_id) ?? { paid: 0, held: 0 };
      if (use.status === "Paid") entry.paid = use._count._all;
      else entry.held = use._count._all;
      usesMap.set(use.voucher_id, entry);
    }
    const vouchers = vouchersRaw.map((voucher): TripApplicableVoucher => {
      const counts = usesMap.get(voucher.voucher_id) ?? { paid: 0, held: 0 };
      let status: TripApplicableVoucher["status"] = "active";
      if (voucher.paused) status = "paused";
      else if (voucher.ends_at && +voucher.ends_at <= +at) status = "expired";
      else if (voucher.starts_at && +voucher.starts_at > +at) status = "upcoming";
      else if (counts.paid + counts.held >= voucher.usage_limit) status = "exhausted";
      return {
        voucher_id: voucher.voucher_id,
        code: voucher.code,
        kind: voucher.kind === "fixed" ? "fixed" : "percent",
        value: voucher.value.toFixed(0),
        minimum: voucher.minimum.toFixed(0),
        all_trips: voucher.trips.length === 0,
        status,
        paid_count: counts.paid,
        held_count: counts.held,
        usage_limit: voucher.usage_limit,
        starts_at: voucher.starts_at?.toISOString() ?? null,
        ends_at: voucher.ends_at?.toISOString() ?? null,
      };
    }).sort((a, b) => voucherStatusOrder[a.status] - voucherStatusOrder[b.status] || a.code.localeCompare(b.code));

    return {
      ...tripPromotionDto({ ...row, fare_policy: effective.policy }),
      campaign_ids: effective.scheduledCampaignIds,
      ...(Object.keys(effective.scheduledCampaignMeta).length ? { campaigns: effective.scheduledCampaignMeta } : {}),
      vouchers,
    };
  }, { isolationLevel: "RepeatableRead" });
}

export async function patchTripPromotion(db: Database, identity: Actor, tripId: number, input: unknown) {
  const parsed = tripPromotionPatchSchema.safeParse(input);
  if (!parsed.success) throw new AppError("INVALID_INPUT", 422);
  const { base_price, fare_sale, fare_tiers, fare_tier_window } = parsed.data;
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
    const window = fare_tier_window === undefined ? existing?.tier_window : fare_tier_window;
    if (fare_tier_window && !tiers.length) throw new AppError("INVALID_INPUT", 422);
    if ((base_price !== undefined || fare_sale !== undefined) && sale && !routeSalePrice(regular, sale)) {
      throw new AppError("INVALID_INPUT", 422);
    }
    const policy = sale || tiers.length ? { sale, tiers, ...(tiers.length && window ? { tier_window: window } : {}) } : null;
    if (fare_sale !== undefined || fare_tiers !== undefined || fare_tier_window !== undefined) {
      const saleChanged = fare_sale !== undefined;
      const groupChanged = fare_tiers !== undefined || fare_tier_window !== undefined;
      if ((saleChanged || groupChanged) && await campaigns.campaignStorageAvailable(tx)) {
        const links = await campaigns.findTripCampaigns(tx, tripId);
        if (links.some(link => link.campaign.kind === "sale" ? saleChanged : groupChanged)) throw new AppError("PROMOTION_MANAGED", 409);
      }
    }
    const updated = await writeTripPromotion(tx, tripId, regular, policy);
    if (regular !== row.base_price.toFixed(0)) {
      await writeAudit(tx, actor.user_id, { action: "TripPriceChanged", record_id: tripId, from: row.base_price.toFixed(0), to: regular });
    }
    if (fare_sale !== undefined || fare_tiers !== undefined || fare_tier_window !== undefined) {
      await writeAudit(tx, actor.user_id, { action: "TripPromotionChanged", record_id: tripId });
    }
    return tripPromotionDto(updated);
  });
}

function campaignPolicy(existing: FarePolicy | null | undefined, offer: FarePolicy, kind: CampaignKind) {
  const sale = kind === "sale" ? offer.sale : existing?.sale ?? null;
  const tiers = kind === "group" ? offer.tiers : existing?.tiers ?? [];
  const window = kind === "group" ? offer.tier_window : existing?.tier_window;
  return sale || tiers.length ? { sale, tiers, ...(tiers.length && window ? { tier_window: window } : {}) } : null;
}

const emptyPolicy: FarePolicy = { sale: null, tiers: [] };

async function saveCampaign(db: Database, identity: Actor, input: unknown, campaignId?: number) {
  const parsed = bulkTripPromotionSchema.safeParse(input);
  if (!parsed.success) throw new AppError("INVALID_INPUT", 422);
  const batch = parsed.data;
  return inTransaction(db, async tx => {
    const actor = await requireActor(tx, identity);
    requireRole(actor, ["Admin"]);
    if (!await campaigns.campaignStorageAvailable(tx)) throw new AppError("PROMOTION_STORAGE_UNAVAILABLE", 503);
    await campaigns.lockCampaignChanges(tx);
    const current = campaignId === undefined ? null : await campaigns.lockCampaign(tx, campaignId);
    if (campaignId !== undefined && (!current || current.kind !== batch.kind)) throw new AppError("NOT_FOUND", 404);
    const previous = current ? await campaigns.findCampaignTrips(tx, current.campaign_id) : [];
    const selectedIds = new Set(batch.trip_ids);
    const rows = await lockTripPromotions(tx, [...new Set([...selectedIds, ...previous.map(({ trip }) => trip.trip_id)])]);
    const selected = rows.filter(row => selectedIds.has(row.trip_id));
    if (selected.length !== selectedIds.size) throw new AppError("NOT_FOUND", 404);
    if (selected.some(row => !row.is_active)) throw new AppError("RESOURCE_CONFLICT", 409);
    if (batch.kind === "sale" && selected.some(row => !routeSalePrice(row.base_price.toFixed(0), batch.fare_sale))) {
      throw new AppError("INVALID_INPUT", 422);
    }
    const policy: FarePolicy = batch.kind === "sale" ? { sale: batch.fare_sale, tiers: [] }
      : { sale: null, tiers: batch.fare_tiers, ...(batch.fare_tier_window ? { tier_window: batch.fare_tier_window } : {}) };
    const window = campaignWindow(batch.kind, policy);
    const others = await campaigns.findScheduleConflicts(tx, [...selectedIds], batch.kind, campaignId);
    const conflict = others.find(other => {
      const terms = readFarePolicy(other.policy);
      if (!terms) return true;
      const existing = campaignWindow(batch.kind, terms);
      return window.start < existing.end && existing.start < window.end;
    });
    if (conflict) {
      const error = new AppError("PROMOTION_OVERLAP", 409, undefined,
        { campaign_id: conflict.campaign_id, campaign_name: conflict.name });
      error.message += ` Chương trình đang trùng lịch: ${conflict.name}.`;
      throw error;
    }
    await lockUser(tx, actor.user_id);
    requireRole(await requireActor(tx, identity), ["Admin"]);
    const defaultName = batch.kind === "sale" ? "Giảm giá tuyến" : "Giảm khi mua nhiều ghế";
    const name = batch.name ?? current?.name ?? `${defaultName} · ${selected[0].name}`.slice(0, 160);
    // Another program may have moved a route before these trip locks were acquired.
    const stillAssigned = current ? await campaigns.findCampaignTrips(tx, current.campaign_id) : [];
    const removedIds = new Set(stillAssigned.map(({ trip }) => trip.trip_id).filter(id => !selectedIds.has(id)));
    const saved = current ? await campaigns.updateCampaign(tx, current.campaign_id, { name, policy })
      : await campaigns.createCampaign(tx, { name, kind: batch.kind, policy });
    for (const row of rows) {
      const included = selectedIds.has(row.trip_id);
      if (!included && !removedIds.has(row.trip_id)) continue;
      await writeTripPromotion(tx, row.trip_id, row.base_price.toFixed(0),
        campaignPolicy(readFarePolicy(row.fare_policy), emptyPolicy, batch.kind));
      if (included) await campaigns.assignTripCampaign(tx, row.trip_id, saved.campaign_id);
      else await campaigns.removeTripCampaign(tx, row.trip_id, saved.campaign_id);
      await writeAudit(tx, actor.user_id, { action: "TripPromotionChanged", record_id: row.trip_id });
    }
    return { applied: selected.length };
  }, { timeout: 15000 });
}

export const applyTripPromotions = (db: Database, identity: Actor, input: unknown) => saveCampaign(db, identity, input);
export const editPromotionCampaign = (db: Database, identity: Actor, id: number, input: unknown) => saveCampaign(db, identity, input, id);

export async function getPromotionDetail(db: Database, identity: Actor, input: unknown, at = new Date()): Promise<PromotionDetail> {
  const parsed = promotionDetailQuerySchema.safeParse(input);
  if (!parsed.success) throw new AppError("INVALID_INPUT", 422);
  const query = parsed.data;
  const pageSize = 15;
  const page = <T>(items: T[], count: number): Page<T> => ({ items, pagination: {
    page: query.page, pageSize, totalItems: count, totalPages: Math.ceil(count / pageSize),
  } });
  return inTransaction(db, async tx => {
    requireRole(await requireActor(tx, identity), ["Admin"]);
    let allTrips = false;
    let campaignPolicy: FarePolicy | null = null;
    let tripPolicy: FarePolicy | null = null;
    if (query.source === "campaign") {
      if (!await campaigns.campaignStorageAvailable(tx)) throw new AppError("PROMOTION_STORAGE_UNAVAILABLE", 503);
      const row = await campaigns.findCampaign(tx, query.id);
      if (!row || row.kind !== query.type) throw new AppError("NOT_FOUND", 404);
      campaignPolicy = readFarePolicy(row.policy);
      if (query.tab === "configuration") {
        if (!campaignPolicy || query.type === "voucher") throw new AppError("RESOURCE_CONFLICT", 409);
        const assignments = await campaigns.findCampaignTrips(tx, row.campaign_id);
        return { tab: "configuration", campaign: {
          campaign_id: row.campaign_id, kind: query.type, name: row.name, policy: campaignPolicy, trips: assignments.map(({ trip }) => trip),
        } };
      }
    } else if (query.source === "voucher") {
      const voucher = await findVoucherById(tx, query.id);
      if (!voucher) throw new AppError("NOT_FOUND", 404);
      allTrips = voucher.trips.length === 0;
    } else {
      const tripRow = await readTripPromotion(tx, query.id);
      if (!tripRow) throw new AppError("NOT_FOUND", 404);
      tripPolicy = readFarePolicy(tripRow.fare_policy);
    }
    if (query.tab === "trips") {
      const { items, count } = await campaigns.readPromotionTrips(tx, query, allTrips, pageSize);
      const policy = query.source === "campaign" ? campaignPolicy : tripPolicy;
      const mapped = items.map(trip => {
        const basePrice = trip.base_price.toFixed(0);
        return {
          trip_id: trip.trip_id,
          name: trip.name,
          is_active: trip.is_active,
          base_price: basePrice,
          ...(query.type === "sale" && policy?.sale
            ? { sale_price: routeSalePrice(basePrice, policy.sale) }
            : {}),
          ...(query.type === "group" && policy?.tiers.length
            ? { group_tiers: policy.tiers }
            : {}),
        };
      });
      return { tab: "trips", items: page(mapped, count), all_trips: allTrips };
    }
    if (query.source === "trip") return { tab: "invoices", recorded: false, items: page([], 0) };
    const { rows, count } = await campaigns.readPromotionInvoices(tx, query, pageSize);
    const field = query.type === "sale" ? "departure_discount" : query.type === "group" ? "group_discount" : "voucher_discount";
    const items = rows.map(row => ({
      invoice_id: row.invoice_id, trip_name: row.departure.trip.name, created_at: row.created_at.toISOString(),
      status: invoiceStatusAt(row, at), total_amount: row.total_amount.toFixed(0),
      discount_amount: fareBreakdownSchema.safeParse(row.fare_breakdown).data?.[field] ?? null,
    }));
    return { tab: "invoices", recorded: true, items: page(items, count) };
  }, { isolationLevel: "RepeatableRead" });
}

export const promotionService = bindDb({ listPromotions, getTripPromotion, patchTripPromotion, applyTripPromotions,
  editPromotionCampaign, getPromotionDetail });
