import "server-only";
import type { z } from "zod";
import { inTransaction, type Database, type Transaction } from "@/server/repositories/database";
import * as catalog from "@/server/repositories/catalog";
import { createPublicCatalogCache, publicCatalogCacheNamespace, type PublicCatalogCache } from "@/server/repositories/public-catalog-cache";
import { catalogQuerySchema, pageQuerySchema, staffCatalogQuerySchema, staffPickupQuerySchema, createTripSchema, tripPatchFieldsSchema, updateTripSchema,
  createPickupSchema, updatePickupSchema, tripDifficultyLevelSchema, type TripDto, type TripSummaryDto,
  type DepartureDto, type DepartureEquipmentDto, type Page } from "@/schemas/catalog";
import { storageImageUrl, supplyImageUrl } from "@/schemas/storage-image";
import { requireActor, requireRole, type Actor, type AuthDatabase } from "@/server/auth/authorization";
import { getAuthRedis } from "@/server/auth/redis";
import { writeAudit } from "@/server/audit";
import { AppError } from "@/server/errors";
import { storeTripCover } from "@/server/trip-cover";
import { activeGroupTiers, activeSalePrice } from "./fare-pricing";
import { tripCampaignPricing } from "./campaign-pricing";
import { routeSalePrice } from "@/lib/route-sale-price";
import type { FarePolicy } from "@/schemas/fare";
import { bindDb } from "./bind-db";
import { staffTripOptionsCache, staffPickupOptionsCache, type StaffTripOptionsCache, type StaffPickupOptionsCache } from "./staff-catalog-options-cache";

const fleetPhoto = storageImageUrl("fleet");
const supplyPhoto = supplyImageUrl;

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new AppError("INVALID_INPUT", 422);
  return parsed.data;
}
function assertId(id: number) {
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) throw new AppError("INVALID_INPUT", 422);
}
function summary(row: catalog.TripSummaryRow): TripSummaryDto {
  return { trip_id: row.trip_id, name: row.name, city: row.city, district: row.district, location_name: row.location_name,
    difficulty_level: tripDifficultyLevelSchema.safeParse(row.difficulty_level).data ?? null, tags: row.tags,
    peak_height_m: row.peak_height_m, source_url: row.source_url, is_active: row.is_active,
    base_price: row.base_price.toFixed(0), length_km: row.length_km.toFixed(2),
    cover_image_url: row.media.findLast(item => item.placement === "Cover")?.storage_url ?? null };
}
function tripDto(row: catalog.TripRow): TripDto {
  const cover = row.media.findLast(item => item.placement === "Cover");
  return { ...summary(row), description: row.description, schedule_content: row.schedule_content,
    media: row.media.filter(item => item.placement !== "Cover" || item === cover)
      .map(({ storage_url, ...item }) => ({ ...item, url: storage_url })) };
}
function page<T>(items: T[], totalItems: number, query: { page: number; pageSize: number }): Page<T> {
  return { items, pagination: { ...query, totalItems, totalPages: Math.ceil(totalItems / query.pageSize) } };
}
async function manager(db: AuthDatabase, identity: Actor) {
  const actor = await requireActor(db, identity);
  requireRole(actor, ["RouteMgr"]);
  return actor;
}
async function findTrip(db: AuthDatabase, id: number, includeInactive = true) {
  const trip = await catalog.findTrip(db, id);
  if (!trip || (!includeInactive && !trip.is_active)) throw new AppError("NOT_FOUND", 404);
  return trip;
}
async function lockTrip(tx: Transaction, id: number) {
  const trip = await catalog.lockTripForUpdate(tx, id);
  if (!trip) throw new AppError("NOT_FOUND", 404);
  return trip;
}
async function publicPageWithPrices(tx: Transaction, basePage: Page<TripSummaryDto>,
  pricing: Pick<catalog.TripSummaryRow, "trip_id" | "base_price" | "fare_policy">[], at: Date): Promise<Page<TripSummaryDto>> {
  const basePrices = new Map<number, string>();
  const activeSales = new Map<number, { policy: FarePolicy; price: string; base: string }>();
  const campaignPricing = await tripCampaignPricing(tx, pricing, at);
  for (const trip of pricing) {
    const base = trip.base_price.toFixed(0);
    basePrices.set(trip.trip_id, base);
    const policy = campaignPricing.get(trip.trip_id)?.policy ?? null;
    const price = activeSalePrice(base, policy, at);
    if (policy && price !== base) activeSales.set(trip.trip_id, { policy, price, base });
  }
  const salePrices = new Map<number, string>();
  const openDepartures = activeSales.size ? await catalog.findPublicTripSaleDepartures(tx, [...activeSales.keys()], at) : [];
  for (const dep of openDepartures) {
    const sale = activeSales.get(dep.trip_id);
    const regular = dep.price_override?.toFixed(0) ?? sale?.base;
    if (sale && regular && activeSalePrice(regular, sale.policy, at) !== regular) salePrices.set(dep.trip_id, sale.price);
  }
  return {
    ...basePage,
    items: basePage.items.map(item => {
      const base_price = basePrices.get(item.trip_id) ?? item.base_price;
      const sale_price = salePrices.get(item.trip_id);
      return { ...item, base_price, ...(sale_price ? { sale_price } : {}) };
    }),
  };
}

export async function listPublicTrips(db: Database, input: unknown = {}, now?: Date, cache?: Pick<PublicCatalogCache, "read">) {
  const query = parse(catalogQuerySchema, input);
  const cached = await cache?.read(query);
  const at = now ?? new Date();
  const { data, basePage } = await inTransaction(db, async tx => {
    if (cached?.page) {
      const ids = cached.page.items.map(trip => trip.trip_id);
      const pricing = ids.length ? await catalog.findPublicTripPricing(tx, ids) : [];
      // A trip locked since the cache was populated also changes pagination.
      if (pricing.length === ids.length) {
        return { data: await publicPageWithPrices(tx, cached.page, pricing, at), basePage: undefined };
      }
    }
    const result = await catalog.findTripsPage(tx, query, true);
    const basePage = page(result.items.map(summary), result.totalItems, { page: query.page, pageSize: query.pageSize });
    return { data: await publicPageWithPrices(tx, basePage, result.items, at), basePage };
  }, { isolationLevel: "RepeatableRead" });
  if (basePage) await cached?.write(basePage);
  return data;
}
export async function listManagedTrips(db: Database, identity: Actor, input: unknown = {}, cache?: Pick<StaffTripOptionsCache, "read">) {
  // Explicitly verify null/missing identities rather than accidentally using the public path.
  await manager(db, identity);
  const { view, ...query } = parse(staffCatalogQuerySchema, input);
  const cached = view === "options" ? await cache?.read(query) : undefined;
  const { data, freshPage } = await inTransaction(db, async tx => {
    await manager(tx, identity);
    if (cached?.page) {
      const ids = cached.page.items.map(trip => trip.trip_id);
      const rows = ids.length ? await catalog.findManagedTripOptionState(tx, ids) : [];
      if (rows.length === ids.length) {
        const live = new Map(rows.map(row => [row.trip_id, row]));
        const items = cached.page.items.map(trip => {
          const state = live.get(trip.trip_id)!;
          return { ...trip, base_price: state.base_price.toFixed(0), is_active: state.is_active };
        });
        return { data: { ...cached.page, items }, freshPage: undefined };
      }
    }
    const result = await catalog.findTripsPage(tx, query, false);
    const freshPage = page(result.items.map(summary), result.totalItems, { page: query.page, pageSize: query.pageSize });
    return { data: freshPage, freshPage };
  }, { isolationLevel: "RepeatableRead" });
  if (freshPage) await cached?.write(freshPage);
  return data;
}
export async function readPublicTrip(db: Database, id: number) {
  assertId(id);
  return tripDto(await findTrip(db, id, false));
}
export async function readManagedTrip(db: Database, identity: Actor, id: number) {
  assertId(id);
  await manager(db, identity);
  return tripDto(await findTrip(db, id));
}

async function listPickups(db: Database, tripId: number, input: unknown, identity?: Actor, cache?: Pick<StaffPickupOptionsCache, "read">) {
  assertId(tripId);
  const { view, ...query } = identity === undefined
    ? { ...parse(pageQuerySchema, input), view: undefined }
    : parse(staffPickupQuerySchema, input);
  const cached = view === "options" ? await cache?.read(query) : undefined;
  const { data, freshPage } = await inTransaction(db, async (tx) => {
    if (identity !== undefined) await manager(tx, identity);
    const trip = await catalog.findTripVisibility(tx, tripId);
    if (!trip || (identity === undefined && !trip.is_active)) throw new AppError("NOT_FOUND", 404);
    if (cached?.page) return { data: cached.page, freshPage: undefined };
    const result = await catalog.findPickupsPage(tx, tripId, query, identity === undefined);
    const freshPage = page(result.items, result.totalItems, query);
    return { data: freshPage, freshPage };
  }, { isolationLevel: "RepeatableRead" });
  if (freshPage) await cached?.write(freshPage);
  return data;
}
export async function listPublicPickups(db: Database, tripId: number, input: unknown = {}) { return listPickups(db, tripId, input); }
export async function listManagedPickups(db: Database, identity: Actor, tripId: number, input: unknown = {}, cache?: Pick<StaffPickupOptionsCache, "read">) {
  await manager(db, identity);
  return listPickups(db, tripId, input, identity, cache);
}
export async function listPublicDepartures(db: Database, tripId: number, input: unknown = {}, now = new Date()) {
  assertId(tripId);
  const query = parse(pageQuerySchema, input);
  return inTransaction(db, async (tx) => {
    const trip = await findTrip(tx, tripId, false);
    const result = await catalog.findPublicDeparturesPage(tx, tripId, now, query);
    const supplies = new Map<number, DepartureEquipmentDto["supplies"]>();
    if (result.items.length) {
      const rows = await catalog.findPublicDepartureSupplies(tx, result.items.map(row => row.departure_id));
      for (const { departure_id, image_url, ...item } of rows) {
        const items = supplies.get(departure_id) ?? [];
        items.push({ ...item, image_url: supplyPhoto.safeParse(image_url).data ?? null });
        supplies.set(departure_id, items);
      }
    }
    const policy = (await tripCampaignPricing(tx, [trip], now)).get(tripId)?.policy ?? null;
    const tiers = activeGroupTiers(policy, now);
    const items: DepartureDto[] = result.items.map(({ price_override, vehicles, ...row }) => {
      const regular = (price_override ?? trip.base_price).toFixed(0);
      const price = activeSalePrice(regular, policy, now);
      const sale = policy?.sale;
      const scheduledPrice = sale && routeSalePrice(regular, sale);
      return { ...row, status: "Open",
      departure_date: row.departure_date.toISOString(), booking_deadline: row.booking_deadline.toISOString(),
      price, ...(price === regular ? {} : { original_price: regular }),
      ...(sale && scheduledPrice && Date.parse(sale.ends_at) > +now
        ? { sale: { price: scheduledPrice, starts_at: sale.starts_at, ends_at: sale.ends_at } } : {}),
      ...(tiers.length > 0 ? { group_tiers: tiers } : {}),
      ...(policy?.tier_window && { group_offer: { ...policy.tier_window, tiers: policy.tiers } }),
      equipment: {
        vehicles: vehicles.map(({ vehicle }) => ({ ...vehicle, image_url: fleetPhoto.safeParse(vehicle.image_url).data ?? null })),
        supplies: supplies.get(row.departure_id) ?? [],
      },
      };
    });
    return page(items, result.totalItems, query);
  }, { isolationLevel: "RepeatableRead" });
}

export async function createTrip(db: Database, identity: Actor, input: unknown, cover?: File) {
  const data = parse(createTripSchema, input);
  const image = cover ? await manager(db, identity).then(() => storeTripCover(cover)) : undefined;
  return inTransaction(db, async (tx) => {
    const actor = await manager(tx, identity);
    const trip = await catalog.insertTrip(tx, data);
    await writeAudit(tx, actor.user_id, { action: "TripCreated", record_id: trip.trip_id, base_price: trip.base_price.toFixed(0) });
    if (!image) return tripDto(trip);
    await catalog.saveTripCover(tx, trip.trip_id, trip.name, image);
    return tripDto(await findTrip(tx, trip.trip_id));
  });
}
export async function updateTrip(db: Database, identity: Actor, tripId: number, input: unknown, cover?: File) {
  assertId(tripId);
  const data = parse(cover ? tripPatchFieldsSchema : updateTripSchema, input);
  const image = cover ? await readManagedTrip(db, identity, tripId).then(() => storeTripCover(cover)) : undefined;
  return inTransaction(db, async (tx) => {
    const actor = await manager(tx, identity);
    const current = await lockTrip(tx, tripId);
    const updated = await catalog.updateTrip(tx, tripId, data);
    if (!current.base_price.equals(updated.base_price)) await writeAudit(tx, actor.user_id,
      { action: "TripPriceChanged", record_id: tripId, from: current.base_price.toFixed(0), to: updated.base_price.toFixed(0) });
    if (current.is_active !== updated.is_active) await writeAudit(tx, actor.user_id,
      { action: "TripAvailabilityChanged", record_id: tripId, from: current.is_active, to: updated.is_active });
    if (!image) return tripDto(updated);
    await catalog.saveTripCover(tx, tripId, updated.name, image);
    return tripDto(await findTrip(tx, tripId));
  });
}
export async function createPickup(db: Database, identity: Actor, tripId: number, input: unknown) {
  assertId(tripId);
  const data = parse(createPickupSchema, input);
  return inTransaction(db, async (tx) => {
    await manager(tx, identity);
    await lockTrip(tx, tripId);
    return catalog.insertPickup(tx, tripId, data);
  });
}
export async function updatePickup(db: Database, identity: Actor, tripId: number, pickupId: number, input: unknown) {
  assertId(tripId); assertId(pickupId);
  const data = parse(updatePickupSchema, input);
  return inTransaction(db, async (tx) => {
    await manager(tx, identity);
    await lockTrip(tx, tripId);
    const pickup = await catalog.findPickupForTrip(tx, tripId, pickupId);
    if (!pickup) throw new AppError("NOT_FOUND", 404);
    return catalog.updatePickup(tx, pickupId, data);
  });
}

// Trips and pickups stay referenced by departures and bookings, so retiring deactivates instead of deleting.
export function retireTrip(db: Database, identity: Actor, tripId: number) {
  return updateTrip(db, identity, tripId, { is_active: false });
}
export function retirePickup(db: Database, identity: Actor, tripId: number, pickupId: number) {
  return updatePickup(db, identity, tripId, pickupId, { is_active: false });
}

let publicCatalogCache: PublicCatalogCache | undefined;
function configuredPublicCatalogCache() {
  if (publicCatalogCache) return publicCatalogCache;
  const namespace = publicCatalogCacheNamespace();
  if (!namespace) return undefined;
  try { return publicCatalogCache = createPublicCatalogCache(getAuthRedis(), namespace); }
  catch { return undefined; }
}

function refreshCatalogAfter<Args extends unknown[], Result>(write: (db: Database, ...args: Args) => Promise<Result>,
  invalidate: (...args: Args) => Promise<void>) {
  return async (db: Database, ...args: Args) => {
    const result = await write(db, ...args);
    await invalidate(...args);
    return result;
  };
}

async function refreshTripCatalogs() {
  await Promise.all([configuredPublicCatalogCache()?.invalidate(), staffTripOptionsCache()?.invalidate()]);
}

async function refreshPickupOptions(_actor: Actor, tripId: number) {
  await staffPickupOptionsCache(tripId)?.invalidate();
}

export const catalogService = bindDb({
  listPublicTrips: (db: Database, input?: unknown, now?: Date) => listPublicTrips(db, input, now, configuredPublicCatalogCache()),
  listManagedTrips: (db: Database, identity: Actor, input?: unknown) => listManagedTrips(db, identity, input, staffTripOptionsCache()),
  listManagedPickups: (db: Database, identity: Actor, tripId: number, input?: unknown) => listManagedPickups(db, identity, tripId, input, staffPickupOptionsCache(tripId)),
  readPublicTrip, readManagedTrip, listPublicPickups, listPublicDepartures,
  createTrip: refreshCatalogAfter(createTrip, refreshTripCatalogs), updateTrip: refreshCatalogAfter(updateTrip, refreshTripCatalogs),
  retireTrip: refreshCatalogAfter(retireTrip, refreshTripCatalogs), createPickup: refreshCatalogAfter(createPickup, refreshPickupOptions),
  updatePickup: refreshCatalogAfter(updatePickup, refreshPickupOptions), retirePickup: refreshCatalogAfter(retirePickup, refreshPickupOptions),
});
