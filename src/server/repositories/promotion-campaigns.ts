import "server-only";
import { Prisma } from "@/generated/prisma/client";
import type { FarePolicy } from "@/schemas/fare";
import type { CampaignKind, PromotionDetailQuery } from "@/schemas/promotions";
import type { DataClient, Transaction } from "./database";

const tripSelect = { trip_id: true, name: true, is_active: true } as const;
const tripPriceSelect = { trip_id: true, name: true, is_active: true, base_price: true } as const;

export async function campaignStorageAvailable(tx: DataClient) {
  const [row] = await tx.$queryRaw<{ available: boolean }[]>`
    SELECT to_regclass('public.invoice_promotion_campaigns') IS NOT NULL AS available
  `;
  return row.available;
}

export function findCampaign(tx: DataClient, campaignId: number) {
  return tx.promotionCampaign.findUnique({ where: { campaign_id: campaignId } });
}

export async function lockCampaign(tx: Transaction, campaignId: number) {
  // Booking already holds a trip lock when its invoice FK takes a key-share lock here.
  await tx.$queryRaw`SELECT campaign_id FROM promotion_campaigns WHERE campaign_id = ${campaignId} FOR NO KEY UPDATE`;
  return findCampaign(tx, campaignId);
}

export function findCampaignTrips(tx: DataClient, campaignId: number) {
  return tx.promotionCampaignTrip.findMany({ where: { campaign_id: campaignId },
    select: { trip: { select: tripSelect } }, orderBy: { trip_id: "asc" } });
}

export function findTripCampaigns(tx: DataClient, tripId: number) {
  return tx.promotionCampaignTrip.findMany({ where: { trip_id: tripId },
    select: { campaign_id: true, campaign: { select: { kind: true, name: true, policy: true } } }, orderBy: { campaign_id: "asc" } });
}

export function findTripsCampaigns(tx: DataClient, tripIds: number[]) {
  return tx.promotionCampaignTrip.findMany({ where: { trip_id: { in: tripIds } },
    select: { trip_id: true, campaign_id: true, campaign: { select: { kind: true, name: true, policy: true } } },
    orderBy: { campaign_id: "asc" } });
}

export async function lockCampaignChanges(tx: Transaction) {
  // Serialize schedule edits before taking campaign/trip locks, including edits moving routes.
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(726401, 1)::text`;
}

export function findScheduleConflicts(tx: Transaction, tripIds: number[], kind: CampaignKind, excludeId?: number) {
  return tx.promotionCampaign.findMany({ where: { kind,
    ...(excludeId === undefined ? {} : { campaign_id: { not: excludeId } }),
    trips: { some: { trip_id: { in: tripIds } } } },
    select: { campaign_id: true, name: true, policy: true } });
}

export function createCampaign(tx: Transaction, data: { name: string; kind: CampaignKind; policy: FarePolicy }) {
  return tx.promotionCampaign.create({ data });
}

export function updateCampaign(tx: Transaction, campaignId: number, data: { name: string; policy: FarePolicy }) {
  return tx.promotionCampaign.update({ where: { campaign_id: campaignId }, data });
}

export function assignTripCampaign(tx: Transaction, tripId: number, campaignId: number) {
  return tx.promotionCampaignTrip.upsert({ where: { trip_id_campaign_id: { trip_id: tripId, campaign_id: campaignId } },
    create: { trip_id: tripId, campaign_id: campaignId }, update: {} });
}

export function removeTripCampaign(tx: Transaction, tripId: number, campaignId: number) {
  return tx.promotionCampaignTrip.deleteMany({ where: { trip_id: tripId, campaign_id: campaignId } });
}

export function insertInvoiceCampaigns(tx: Transaction, invoiceId: number, campaignIds: number[]) {
  return tx.invoicePromotionCampaign.createMany({ data: campaignIds.map(campaign_id => ({ invoice_id: invoiceId, campaign_id })) });
}

export async function readPromotionTrips(tx: DataClient, query: PromotionDetailQuery, allTrips: boolean, pageSize: number) {
  const where: Prisma.TripWhereInput = query.source === "campaign"
    ? { promotion_campaigns: { some: { campaign_id: query.id } } }
    : query.source === "trip" ? { trip_id: query.id }
      : allTrips ? { is_active: true } : { voucher_scopes: { some: { voucher_id: query.id } } };
  const [items, count] = await Promise.all([
    tx.trip.findMany({ where, select: tripPriceSelect, orderBy: [{ name: "asc" }, { trip_id: "asc" }],
      skip: (query.page - 1) * pageSize, take: pageSize }),
    tx.trip.count({ where }),
  ]);
  return { items, count };
}

export async function readPromotionInvoices(tx: DataClient, query: PromotionDetailQuery, pageSize: number) {
  const where: Prisma.InvoiceWhereInput = query.source === "campaign"
    ? { promotion_campaigns: { some: { campaign_id: query.id } } } : { voucher_id: query.id };
  const [rows, count] = await Promise.all([
    tx.invoice.findMany({ where, skip: (query.page - 1) * pageSize, take: pageSize,
      orderBy: [{ created_at: "desc" }, { invoice_id: "desc" }],
      select: { invoice_id: true, created_at: true, expires_at: true, status: true, fare_breakdown: true,
        total_amount: true, departure: { select: { trip: { select: { name: true } } } } } }),
    tx.invoice.count({ where }),
  ]);
  return { rows, count };
}
