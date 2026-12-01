import "server-only";
import type { z } from "zod";
import { inTransaction, type Database, type Transaction } from "@/server/repositories/database";
import * as departures from "@/server/repositories/departures";
import { agreedCrewFees, insertExpense, recordedStaffFee } from "@/server/repositories/expenses";
import { assertConfirmingAssignments, assertOpeningAssignments } from "./assignments";
import type { Page } from "@/schemas/catalog";
import { createDepartureSchema, departureQuerySchema, updateDepartureSchema, type DepartureOptionDto, type EndedDepartureDto, type ManagedDepartureDto } from "@/schemas/departure";
import { requireActor, requireRole, type Actor, type AuthDatabase } from "@/server/auth/authorization";
import { writeAudit } from "@/server/audit";
import { AppError } from "@/server/errors";
import { bindDb } from "./bind-db";
import { readFarePolicy } from "./fare-pricing";
import type { FarePolicy } from "@/schemas/fare";

type Schedule = { pickup_id: number; pickup_time: Date }[];
type DepartureStatus = ManagedDepartureDto["status"];
const closedDepartures = ["Ended", "Cancelled", "Rescheduled"];
// Draft -> Open runs the opening checks in updateDeparture; Running -> Ended is the Leader flow (L02).
// MVP never enters Cancelled/Rescheduled, not even for Admin (scope 17/10/2026).
const nextStatus: Partial<Record<DepartureStatus, DepartureStatus>> = { Open: "Closed", Closed: "Confirmed", Confirmed: "Running" };
const DAY_MS = 86_400_000;

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new AppError("INVALID_INPUT", 422);
  return parsed.data;
}
function assertId(id: number) {
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) throw new AppError("INVALID_INPUT", 422);
}
function dto(row: departures.DepartureRow): ManagedDepartureDto {
  const { trip, pickups, fare_policy, ...fields } = row;
  const policy = readFarePolicy(fare_policy);
  return { ...fields, departure_date: row.departure_date.toISOString(), booking_deadline: row.booking_deadline.toISOString(),
    price_override: row.price_override?.toFixed(0) ?? null, price: (row.price_override ?? trip.base_price).toFixed(0),
    ...(policy ? { fare_policy: policy } : {}),
    pickups: pickups.map(({ pickup, ...item }) => ({ ...item, ...pickup, pickup_time: item.pickup_time.toISOString() })) };
}

async function routeManager(db: AuthDatabase, identity: Actor) {
  const actor = await requireActor(db, identity);
  requireRole(actor, ["RouteMgr"]);
  return actor;
}
async function lockActiveTrip(tx: Transaction, tripId: number) {
  const trip = await departures.lockTrip(tx, tripId);
  if (!trip) throw new AppError("NOT_FOUND", 404);
  if (!trip.is_active) throw new AppError("RESOURCE_CONFLICT", 409);
  return trip;
}

function assertFarePolicy(policy: FarePolicy | null, regularPrice: string) {
  if (policy?.sale && BigInt(policy.sale.price) >= BigInt(regularPrice)) throw new AppError("INVALID_INPUT", 422);
}

async function resolveOwner(tx: Transaction, actor: Actor, requested?: number) {
  // RouteMgr owns the Drafts they create; only Admin picks someone else.
  if (actor.role !== "Admin") {
    if (requested !== undefined && requested !== actor.user_id) throw new AppError("FORBIDDEN", 403);
    requested = actor.user_id;
  }
  if (requested === undefined) throw new AppError("INVALID_INPUT", 422);
  const owner = await departures.lockUser(tx, requested);
  if (owner?.role !== "RouteMgr" || owner.status !== "Active") throw new AppError("INVALID_INPUT", 422);
  return requested;
}
function assertSchedule(dates: { departure_date: Date; booking_deadline: Date }, schedule: Schedule, now: Date) {
  if (dates.booking_deadline <= now || dates.booking_deadline > dates.departure_date) throw new AppError("INVALID_INPUT", 422);
  // Pickups happen after sales close and around the departure, never on another day's trip.
  for (const item of schedule) {
    if (item.pickup_time < dates.booking_deadline
      || Math.abs(item.pickup_time.getTime() - dates.departure_date.getTime()) > DAY_MS) throw new AppError("INVALID_INPUT", 422);
  }
}
async function assertTransition(tx: Transaction, current: departures.DepartureRow, status: DepartureStatus, now: Date) {
  if (nextStatus[current.status] !== status) throw new AppError("RESOURCE_CONFLICT", 409);
  if (status === "Closed") {
    // Pending holds do not count as sold out; reaching the deadline still closes sales.
    if (now < current.booking_deadline && await departures.countUnsoldSeats(tx, current.departure_id)) {
      throw new AppError("RESOURCE_CONFLICT", 409);
    }
    return;
  }
  if (status === "Confirmed") {
    if (await departures.countValidTickets(tx, current.departure_id) < current.min_passengers) throw new AppError("RESOURCE_CONFLICT", 409);
  } else {
    // Operations can start at the first pickup, including the previous local evening, or the departure time.
    const startsAt = current.pickups.reduce((earliest, pickup) => Math.min(earliest, pickup.pickup_time.getTime()),
      current.departure_date.getTime());
    if (now.getTime() < startsAt) throw new AppError("RESOURCE_CONFLICT", 409);
  }
  // Confirmed and Running both require a complete, still-eligible crew: crew may have changed since confirmation.
  await assertConfirmingAssignments(tx, current.departure_id, current.departure_date);
}
async function assertTripPickups(tx: Transaction, tripId: number, schedule: Schedule) {
  if (!schedule.length) return;
  const found = await departures.lockActivePickups(tx, tripId, schedule.map((item) => item.pickup_id));
  if (found !== schedule.length) throw new AppError("INVALID_INPUT", 422);
}

export async function createDeparture(db: Database, identity: Actor, tripId: number, input: unknown, now = new Date()) {
  assertId(tripId);
  const { pickups, invoice_owner_user_id, fare_policy, ...data } = parse(createDepartureSchema, input);
  return inTransaction(db, async (tx) => {
    const actor = await routeManager(tx, identity);
    const trip = await lockActiveTrip(tx, tripId);
    if (fare_policy !== undefined) {
      requireRole(actor, ["Admin"]);
      assertFarePolicy(fare_policy, data.price_override ?? trip.base_price);
    }
    const owner = await resolveOwner(tx, actor, invoice_owner_user_id);
    assertSchedule(data, pickups, now);
    await assertTripPickups(tx, tripId, pickups);
    const row = await departures.createDeparture(tx, { ...data, ...departures.farePolicyData(fare_policy),
      trip_id: tripId, status: "Draft", invoice_owner_user_id: owner, pickups: { create: pickups } });
    if (fare_policy) await writeAudit(tx, actor.user_id, { action: "FarePolicyChanged", record_id: row.departure_id });
    return dto(row);
  });
}

export async function listManagedDepartures(db: Database, identity: Actor, tripId: number, input: unknown = {}): Promise<Page<ManagedDepartureDto>> {
  assertId(tripId);
  const query = parse(departureQuerySchema, input);
  return inTransaction(db, async (tx) => {
    await routeManager(tx, identity);
    if (!await departures.countTrip(tx, tripId)) throw new AppError("NOT_FOUND", 404);
    const { rows, totalItems } = await departures.pageDepartures(tx, tripId, query);
    return { items: rows.map(dto), pagination: { page: query.page, pageSize: query.pageSize, totalItems,
      totalPages: Math.ceil(totalItems / query.pageSize) } };
  }, { isolationLevel: "RepeatableRead" });
}

export async function readManagedDeparture(db: Database, identity: Actor, departureId: number) {
  assertId(departureId);
  await routeManager(db, identity);
  const row = await departures.findDeparture(db, departureId);
  if (!row) throw new AppError("NOT_FOUND", 404);
  return dto(row);
}

export async function updateDeparture(db: Database, identity: Actor, departureId: number, input: unknown, now = new Date()) {
  assertId(departureId);
  const { status, pickups, invoice_owner_user_id, fare_policy, price_override, ...fields } = parse(updateDepartureSchema, input);
  return inTransaction(db, async (tx) => {
    const actor = await routeManager(tx, identity);
    const current = await departures.lockDeparture(tx, departureId);
    if (!current) throw new AppError("NOT_FOUND", 404);
    if (status !== undefined && status !== "Open") {
      // Later edges only move the status; a departure on sale keeps its schedule and owner (no reschedule in MVP).
      if (invoice_owner_user_id !== undefined || fare_policy !== undefined || price_override !== undefined
        || pickups !== undefined || Object.values(fields).some((value) => value !== undefined)) {
        throw new AppError("INVALID_INPUT", 422);
      }
      await assertTransition(tx, current, status, now);
      await departures.updateDeparture(tx, departureId, { status });
      await writeAudit(tx, actor.user_id, { action: "DepartureStatusChanged", record_id: departureId, from: current.status, to: status });
      return dto((await departures.findDeparture(tx, departureId))!);
    }
    let owner: number | undefined;
    if (invoice_owner_user_id !== undefined) {
      // Reassignment is Admin-only and affects new invoices only; issued invoices keep their snapshot.
      if (actor.role !== "Admin") throw new AppError("FORBIDDEN", 403);
      if (closedDepartures.includes(current.status)) throw new AppError("RESOURCE_CONFLICT", 409);
      owner = await resolveOwner(tx, actor, invoice_owner_user_id);
    }
    const editingSchedule = pickups !== undefined || Object.values(fields).some((value) => value !== undefined);
    if ((editingSchedule || status) && current.status !== "Draft") throw new AppError("RESOURCE_CONFLICT", 409);
    if (fare_policy !== undefined || price_override !== undefined) {
      if (current.status !== "Draft" && current.status !== "Open") throw new AppError("RESOURCE_CONFLICT", 409);
      if (fare_policy !== undefined || current.status === "Open") requireRole(actor, ["Admin"]);
      const trip = await lockActiveTrip(tx, current.trip_id);
      const regular = price_override === undefined ? current.price_override?.toFixed(0) : price_override;
      const policy = fare_policy === undefined ? readFarePolicy(current.fare_policy) : fare_policy;
      assertFarePolicy(policy, regular ?? trip.base_price);
    }
    if (fields.departure_date && fields.departure_date.getTime() !== current.departure_date.getTime()
      && await departures.countResources(tx, departureId)) throw new AppError("RESOURCE_CONFLICT", 409);
    const schedule = pickups ?? current.pickups.map(({ pickup_id, pickup_time }) => ({ pickup_id, pickup_time }));
    if (editingSchedule || (price_override !== undefined && current.status === "Draft") || status) {
      assertSchedule({ ...current, ...fields }, schedule, now);
    }
    // Match catalog's trip-before-pickup lock order, including combined edit-and-open requests.
    if (status === "Open") await lockActiveTrip(tx, current.trip_id);
    if (pickups) {
      await assertTripPickups(tx, current.trip_id, pickups);
      await departures.replacePickups(tx, departureId, pickups);
    }
    if (status === "Open") {
      const ownerId = owner ?? current.invoice_owner?.user_id;
      const ownerAccount = ownerId ? await departures.lockUser(tx, ownerId) : null;
      if (ownerAccount?.role !== "RouteMgr" || ownerAccount.status !== "Active") throw new AppError("RESOURCE_CONFLICT", 409);
      if (!schedule.length) throw new AppError("RESOURCE_CONFLICT", 409);
      await assertTripPickups(tx, current.trip_id, schedule);
      await assertOpeningAssignments(tx, departureId, fields.departure_date ?? current.departure_date);
    }
    await departures.updateDeparture(tx, departureId,
      { ...fields, price_override, ...departures.farePolicyData(fare_policy), ...(owner !== undefined ? { invoice_owner_user_id: owner } : {}), ...(status ? { status } : {}) });
    if (fare_policy !== undefined || (price_override !== undefined && price_override !== (current.price_override?.toFixed(0) ?? null))) {
      await writeAudit(tx, actor.user_id, { action: "FarePolicyChanged", record_id: departureId });
    }
    if (owner !== undefined && owner !== current.invoice_owner?.user_id) await writeAudit(tx, actor.user_id,
      { action: "DepartureOwnerChanged", record_id: departureId, from: current.invoice_owner?.user_id ?? null, to: owner });
    if (status && status !== current.status) await writeAudit(tx, actor.user_id,
      { action: "DepartureStatusChanged", record_id: departureId, from: current.status, to: status });
    return dto((await departures.findDeparture(tx, departureId))!);
  });
}

// L02 (SCRUM-38): the assigned Leader, or Admin, ends a Running departure. Visibility matches the Leader list
// and the L01 manifest: unassigned, inactive or before Confirmed is the same 404 as a missing departure.
// The departure lock is FOR UPDATE, so check-ins waiting on it (FOR SHARE) see Ended and stop.
// Paid/Valid/Sold, ticket codes and check-in states are untouched; Absent never triggers a refund.
const leaderStatuses: readonly DepartureStatus[] = ["Confirmed", "Running", "Ended"];
export async function endLeaderDeparture(db: Database, identity: Actor, departureId: number): Promise<EndedDepartureDto> {
  assertId(departureId);
  return inTransaction(db, async (tx) => {
    const actor = await requireActor(tx, identity);
    requireRole(actor, ["Leader"]);
    const current = await departures.lockDeparture(tx, departureId);
    if (!current || !leaderStatuses.includes(current.status)) throw new AppError("NOT_FOUND", 404);
    if (actor.role !== "Admin" && !await departures.isLeaderAssigned(tx, departureId, actor.user_id)) {
      throw new AppError("NOT_FOUND", 404);
    }
    // A retry after a lost response is a success that changes nothing and writes no second audit row.
    if (current.status === "Ended") return { departure_id: departureId, status: "Ended", changed: false };
    if (current.status !== "Running") throw new AppError("RESOURCE_CONFLICT", 409);
    await departures.updateDeparture(tx, departureId, { status: "Ended" });
    for (const crew of await agreedCrewFees(tx, departureId)) {
      const previous = await recordedStaffFee(tx, departureId, crew.staff_id);
      const balance = BigInt(crew.agreed_fee!.toFixed(0)) - BigInt(previous._sum.amount?.toFixed(0) ?? "0");
      if (balance <= BigInt(0)) continue;
      const amount = balance.toString();
      const cost = await insertExpense(tx, { departure_id: departureId, staff_id: crew.staff_id, cost_type: "Staff",
        description: "Thù lao theo phân công chuyến", amount, idempotency_key: `crew-fee:${crew.dep_staff_id}` });
      await writeAudit(tx, actor.user_id, { action: "MoneyRecorded", table_name: "departure_costs", record_id: cost.cost_id, amount });
    }
    await writeAudit(tx, actor.user_id, { action: "DepartureStatusChanged", record_id: departureId, from: "Running", to: "Ended" });
    return { departure_id: departureId, status: "Ended", changed: true };
  });
}

export async function listDepartureOptions(db: Database, identity: Actor, input: unknown = {}): Promise<Page<DepartureOptionDto>> {
  const query = parse(departureQuerySchema, input);
  return inTransaction(db, async (tx) => {
    const actor = await requireActor(tx, identity);
    requireRole(actor, ["HRMgr", "RouteMgr"]);
    const { rows, totalItems } = await departures.pageDepartureOptions(tx, query, actor.role === "RouteMgr" ? actor.user_id : undefined);
    return { items: rows.map(({ departure_id, departure_date, status, trip }) => ({ departure_id,
      departure_date: departure_date.toISOString(), status, trip_name: trip.name })),
    pagination: { page: query.page, pageSize: query.pageSize, totalItems, totalPages: Math.ceil(totalItems / query.pageSize) } };
  }, { isolationLevel: "RepeatableRead" });
}

export const departureService = bindDb({ createDeparture, endLeaderDeparture, listManagedDepartures, listDepartureOptions, readManagedDeparture, updateDeparture });
