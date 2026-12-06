import "server-only";
import { randomBytes } from "node:crypto";
import { holdSeatsSchema, type HoldDto, type HoldSeatsInput } from "@/schemas/booking";
import { requireActor, requireRole, type Actor } from "@/server/auth/authorization";
import { AppError } from "@/server/errors";
import { inTransaction, type Database, type Transaction } from "@/server/repositories/database";
import * as bookings from "@/server/repositories/bookings";
import { bindDb } from "./bind-db";
import { consumeBookingRateLimit } from "./booking-rate-limit";
import { fareBreakdownSchema, fareQuoteInputSchema } from "@/schemas/fare";
import { activeGroupTiers, fareQuote, type VoucherTerms } from "./fare-pricing";
import { tripCampaignPricing } from "./campaign-pricing";
import * as vouchers from "@/server/repositories/vouchers";
import { campaignStorageAvailable, insertInvoiceCampaigns } from "@/server/repositories/promotion-campaigns";
import type { FareBreakdown } from "@/schemas/fare";

async function recordAppliedCampaigns(tx: Transaction, invoiceId: number, ids: Partial<Record<"sale" | "group", number>>, fare: FareBreakdown) {
  if (fare.departure_discount === "0" && fare.group_discount === "0") return;
  if (!await campaignStorageAvailable(tx)) return;
  const applied = Object.entries(ids).filter(([kind]) => (kind === "sale" ? fare.departure_discount : fare.group_discount) !== "0");
  if (applied.length) await insertInvoiceCampaigns(tx, invoiceId, applied.map(([, id]) => id));
}

function dto(row: bookings.HoldRow): HoldDto {
  const fare = fareBreakdownSchema.safeParse(row.fare_breakdown).data;
  return { invoice_id: row.invoice_id, departure_id: row.departure_id, payment_code: row.payment_code, status: row.status,
    total_amount: row.total_amount.toFixed(0), expires_at: row.expires_at.toISOString(),
    responsible_name_snapshot: row.responsible_name_snapshot, responsible_role_snapshot: row.responsible_role_snapshot,
    ...(fare ? { fare_breakdown: fare } : {}),
    tickets: row.details.map(item => ({ detail_id: item.detail_id, dep_seat_id: item.dep_seat_id, dep_pickup_id: item.dep_pickup_id,
      passenger_name: item.passenger_name, seat_name: item.seat.seat.seat_name, unit_price: item.unit_price.toFixed(0) })) };
}
function replay(row: bookings.HoldRow, departureId: number, requested: HoldSeatsInput["seats"], input: HoldSeatsInput) {
  const originalVoucher = fareBreakdownSchema.safeParse(row.fare_breakdown).data?.voucher_code ?? null;
  const same = row.departure_id === departureId && row.quote_key === (input.quote_key ?? null)
    && originalVoucher === (input.voucher_code ?? null) && row.details.length === requested.length && row.details.every((item, index) => {
    const seat = requested[index];
    return item.dep_seat_id === seat.dep_seat_id && item.dep_pickup_id === seat.dep_pickup_id
      && item.passenger_name === seat.passenger_name && item.passenger_phone === seat.passenger_phone
      && item.emergency_contact === seat.emergency_contact && item.health_declaration === seat.health_declaration;
  });
  if (!same) throw new AppError("RESOURCE_CONFLICT", 409);
  return dto(row);
}

function assertDepartureId(departureId: number) {
  if (!Number.isInteger(departureId) || departureId < 1 || departureId > 2147483647) throw new AppError("INVALID_INPUT", 422);
}
function parseHold(departureId: number, input: unknown): HoldSeatsInput {
  assertDepartureId(departureId);
  const parsed = holdSeatsSchema.safeParse(input);
  if (!parsed.success) throw new AppError("INVALID_INPUT", 422);
  return parsed.data;
}

function assertOnSale(departure: NonNullable<Awaited<ReturnType<typeof bookings.readBookingDeparture>>>, active: boolean, at: Date) {
  if (departure.status !== "Open" || departure.is_demo || !active ||
    departure.booking_deadline <= at || departure.departure_date <= at) throw new AppError("RESOURCE_CONFLICT", 409);
}

async function voucherTerms(tx: Transaction, row: vouchers.VoucherRow | null | undefined, tripId: number, at: Date): Promise<VoucherTerms> {
  if (!row || row.paused || (row.starts_at && row.starts_at > at) || (row.ends_at && row.ends_at <= at)) {
    throw new AppError("VOUCHER_INVALID", 422);
  }
  if (row.trips.length && !row.trips.some(trip => trip.trip_id === tripId)) throw new AppError("VOUCHER_SCOPE", 422);
  if (await vouchers.countVoucherUses(tx, row.voucher_id, at) >= row.usage_limit) throw new AppError("VOUCHER_EXHAUSTED", 409);
  return { code: row.code, kind: row.kind === "percent" ? "percent" : "fixed", value: row.value.toFixed(0), minimum: row.minimum.toFixed(0) };
}

export async function quoteSeats(db: Database, identity: Actor, departureId: number, input: unknown, now?: Date) {
  assertDepartureId(departureId);
  const parsed = fareQuoteInputSchema.safeParse(input);
  if (!parsed.success) throw new AppError("INVALID_INPUT", 422);
  const { seat_count, voucher_code } = parsed.data;
  return inTransaction(db, async tx => {
    requireRole(await requireActor(tx, identity), ["Customer"]);
    const departure = await bookings.readBookingDeparture(tx, departureId);
    if (!departure) throw new AppError("NOT_FOUND", 404);
    const trip = await bookings.readBookingTrip(tx, departure.trip_id);
    const limit = await bookings.readBookingSetting(tx, "MAX_SEATS_PER_INVOICE");
    const at = now ?? new Date();
    assertOnSale(departure, trip.is_active, at);
    if (seat_count > limit) throw new AppError("INVALID_INPUT", 422);
    const voucher = voucher_code ? await voucherTerms(tx, await vouchers.findVoucher(tx, voucher_code), departure.trip_id, at) : undefined;
    const policy = (await tripCampaignPricing(tx, [{ ...trip, trip_id: departure.trip_id }], at)).get(departure.trip_id)?.policy ?? null;
    const available = activeGroupTiers(policy, at).some(tier => tier.min_seats > seat_count && tier.min_seats <= limit)
      ? await bookings.countAvailableBookingSeats(tx, departureId, at) : limit;
    return fareQuote(departureId, { original: (departure.price_override ?? trip.base_price).toFixed(0),
      policy, seats: seat_count, voucher, at }, Math.min(limit, available));
  }, { isolationLevel: "RepeatableRead" });
}

// Key -> departure -> trip -> users ASC -> voucher -> invoices ASC -> all affected seats ASC.
// Assignment/status/account writers use conflicting locks; snapshots stay stable until commit.
export async function holdSeats(db: Database, identity: Actor, departureId: number, input: unknown, now?: Date): Promise<HoldDto> {
  const request = parseHold(departureId, input);
  const { idempotency_key, seats, quote_key, voucher_code } = request;
  const requested = [...seats].sort((a, b) => a.dep_seat_id - b.dep_seat_id);
  const seatIds = requested.map(seat => seat.dep_seat_id);
  return inTransaction(db, async tx => {
    let actor = await requireActor(tx, identity);
    requireRole(actor, ["Customer"]);
    await bookings.lockHoldKey(tx, actor.user_id, idempotency_key);
    const existing = await bookings.findHoldByKey(tx, actor.user_id, idempotency_key);
    if (existing) {
      await bookings.lockBookingUsers(tx, [actor.user_id]);
      actor = await requireActor(tx, identity);
      requireRole(actor, ["Customer"]);
      return replay(existing, departureId, requested, request);
    }
    const departure = await bookings.lockBookingDeparture(tx, departureId);
    if (!departure) throw new AppError("NOT_FOUND", 404);
    const trip = await bookings.lockBookingTrip(tx, departure.trip_id);
    const users = await bookings.lockBookingUsers(tx, [actor.user_id,
      ...(departure.invoice_owner_user_id === null ? [] : [departure.invoice_owner_user_id])]);
    actor = await requireActor(tx, identity);
    requireRole(actor, ["Customer"]);
    const owner = users.find(user => user.user_id === departure.invoice_owner_user_id);
    if (!owner || owner.role !== "RouteMgr" || owner.status !== "Active") throw new AppError("RESOURCE_CONFLICT", 409);
    assertOnSale(departure, trip.is_active, now ?? new Date());
    const limit = await bookings.readBookingSetting(tx, "MAX_SEATS_PER_INVOICE");
    if (requested.length > limit) throw new AppError("INVALID_INPUT", 422);
    const ttlMinutes = await bookings.readBookingSetting(tx, "SEAT_TTL_MINUTES");
    const pickupIds = [...new Set(requested.map(seat => seat.dep_pickup_id))];
    if (await bookings.countBookingPickups(tx, departureId, departure.trip_id, pickupIds) !== pickupIds.length) {
      throw new AppError("INVALID_INPUT", 422);
    }
    const voucherRow = voucher_code ? await vouchers.lockVoucher(tx, { code: voucher_code }) : undefined;
    const oldIds = await bookings.lockSeatInvoices(tx, departureId, seatIds);
    const locked = await bookings.lockHoldSeats(tx, departureId, seatIds, oldIds);
    const mine = locked.filter(row => row.departure_id === departureId && seatIds.includes(row.dep_seat_id));
    if (mine.length !== seatIds.length) throw new AppError("INVALID_INPUT", 422);
    // Time must be evaluated after lock waits, so no new booking crosses the deadline.
    const at = now ?? new Date();
    assertOnSale(departure, trip.is_active, at);
    const expired = await bookings.findExpiredHolds(tx, oldIds, at);
    for (const seat of mine) {
      const reclaimable = seat.status === "Locked" && seat.locked_until !== null && seat.locked_until <= at
        && seat.invoice_id !== null && expired.includes(seat.invoice_id);
      if (seat.status !== "Available" && !reclaimable) throw new AppError("RESOURCE_CONFLICT", 409);
    }
    if (expired.length) await bookings.expireHolds(tx, expired);
    const expiresAt = new Date(at.getTime() + ttlMinutes * 60_000);
    const voucher = voucher_code ? await voucherTerms(tx, voucherRow, departure.trip_id, at) : undefined;
    const pricing = (await tripCampaignPricing(tx, [{ ...trip, trip_id: departure.trip_id }], at)).get(departure.trip_id)!;
    const quote = fareQuote(departureId, { original: (departure.price_override ?? trip.base_price).toFixed(0),
      policy: pricing.policy,
      seats: requested.length, voucher, at }, limit);
    if (quote_key ? quote_key !== quote.quote_key : (quote.fare.savings_amount !== "0" || !!voucher)) {
      throw new AppError("FARE_CHANGED", 409, undefined, quote);
    }
    const invoice = await bookings.insertHoldInvoice(tx, { customer_id: actor.user_id, departure_id: departureId,
      payment_code: `GT${randomBytes(5).toString("hex").toUpperCase()}`, total_amount: quote.fare.total_amount,
      fare_breakdown: quote.fare, quote_key, voucher_id: voucherRow?.voucher_id,
      status: "Pending", expires_at: expiresAt, idempotency_key, ...(now ? { created_at: now } : {}),
      responsible_user_id: owner.user_id, responsible_name_snapshot: owner.full_name, responsible_role_snapshot: "RouteMgr" });
    for (const seatId of seatIds) {
      if (await bookings.acquireHoldSeat(tx, departureId, seatId, invoice.invoice_id, expiresAt) !== 1) {
        throw new AppError("RESOURCE_CONFLICT", 409);
      }
    }
    await bookings.insertHoldDetails(tx, requested.map(seat => ({ ...seat, invoice_id: invoice.invoice_id, unit_price: quote.fare.sale_unit_price })));
    await recordAppliedCampaigns(tx, invoice.invoice_id, pricing.campaignIds, quote.fare);
    return dto(await bookings.findHold(tx, invoice.invoice_id));
  });
}

// Redis admission precedes all resource locks; the core transaction revalidates identity.
export async function holdRateLimitedSeats(db: Database, identity: Actor, departureId: number, input: unknown, trustedSource?: string): Promise<HoldDto> {
  const actor = await requireActor(db, identity);
  requireRole(actor, ["Customer"]);
  const request = parseHold(departureId, input);
  await consumeBookingRateLimit(actor.user_id, trustedSource);
  return holdSeats(db, actor, departureId, request);
}

export const bookingService = bindDb({ holdSeats: holdRateLimitedSeats,
  async quoteSeats(db: Database, identity: Actor, departureId: number, input: unknown, trustedSource?: string) {
    const actor = await requireActor(db, identity);
    requireRole(actor, ["Customer"]);
    await consumeBookingRateLimit(actor.user_id, trustedSource, "quote");
    return quoteSeats(db, actor, departureId, input);
  },
});
