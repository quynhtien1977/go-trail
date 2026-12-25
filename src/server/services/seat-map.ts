import "server-only";
import type { SeatMapDto } from "@/schemas/seat-map";
import { requireActor, requireRole, type Actor } from "@/server/auth/authorization";
import { AppError } from "@/server/errors";
import { inTransaction, type Database } from "@/server/repositories/database";
import { findManagedSeatMap, findPublicSeatMap } from "@/server/repositories/seat-map";
import { readBookingSetting } from "@/server/repositories/bookings";
import { bindDb } from "./bind-db";

export type { SeatMapDto } from "@/schemas/seat-map";

type RawSeatMapVehicle = {
  dep_vehicle_id: number;
  vehicle: { vehicle_type: string; plate_number?: string };
  seats: {
    dep_seat_id: number;
    status: "Available" | "Locked" | "Sold";
    locked_until: Date | null;
    seat: { seat_name: string; floor_level: number; x_position: number; y_position: number };
  }[];
};

function assertDepartureId(departureId: number) {
  if (!Number.isInteger(departureId) || departureId < 1 || departureId > 2147483647) {
    throw new AppError("INVALID_INPUT", 422);
  }
}

function mapSeatLayout(vehicles: RawSeatMapVehicle[], now: Date, includePlate: boolean): SeatMapDto["vehicles"] {
  return vehicles.map((item) => ({
    dep_vehicle_id: item.dep_vehicle_id,
    vehicle_type: item.vehicle.vehicle_type,
    ...(includePlate && item.vehicle.plate_number !== undefined ? { plate_number: item.vehicle.plate_number } : {}),
    seats: item.seats.map(({ dep_seat_id, status, locked_until, seat }) => ({
      dep_seat_id,
      ...seat,
      // An expired hold is free to take now; cleanup of the row can happen later.
      status: status === "Locked" && locked_until !== null && locked_until <= now ? "Available" : status,
    }))
      .sort((a, b) => a.floor_level - b.floor_level || a.y_position - b.y_position || a.x_position - b.x_position
        || a.dep_seat_id - b.dep_seat_id),
  }));
}

// Public: never select invoice_id, buyer, passenger or plate data, only what a seat picker draws.
export async function readPublicSeatMap(db: Database, departureId: number, now = new Date()): Promise<SeatMapDto> {
  assertDepartureId(departureId);
  const departure = await findPublicSeatMap(db, departureId, now);
  if (!departure) throw new AppError("NOT_FOUND", 404);
  const maxSeats = await readBookingSetting(db, "MAX_SEATS_PER_INVOICE");
  return {
    departure_id: departure.departure_id,
    booking_seat_limit: maxSeats,
    vehicles: mapSeatLayout(departure.vehicles, now, false),
  };
}

// Staff/Admin: read-only seat availability across all departure statuses without customer or invoice PII.
export async function readManagedSeatMap(db: Database, identity: Actor, departureId: number, now = new Date()): Promise<SeatMapDto> {
  assertDepartureId(departureId);
  return inTransaction(db, async (tx) => {
    const actor = await requireActor(tx, identity);
    requireRole(actor, ["RouteMgr", "HRMgr"]);
    const departure = await findManagedSeatMap(tx, departureId);
    if (!departure) throw new AppError("NOT_FOUND", 404);
    return {
      departure_id: departure.departure_id,
      vehicles: mapSeatLayout(departure.vehicles, now, true),
    };
  }, { isolationLevel: "RepeatableRead" });
}

export const seatMapService = bindDb({ readPublicSeatMap, readManagedSeatMap });
