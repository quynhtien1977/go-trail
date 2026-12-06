import "server-only";
import { z } from "zod";
import type { AuthDatabase } from "./auth/authorization";
import { userRoles } from "@/schemas/auth";
import { vehicleStatuses } from "@/schemas/fleet";
import { AppError } from "./errors";
import { insertAudit, insertAudits } from "./repositories/audit";

import { internalAccountRoles, internalProfileFields, settingKeys } from "@/schemas/admin";

const id = z.number().int().positive().max(2147483647);
const departureStatuses = ["Draft", "Open", "Closed", "Confirmed", "Running", "Ended", "Cancelled", "Rescheduled"] as const;
const amount = z.string().regex(/^(0|[1-9]\d{0,13})$/);
const eventSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("SettingChanged"), record_id: z.enum(settingKeys), from: z.string().max(20), to: z.string().max(20) }),
  z.strictObject({ action: z.literal("RoleChanged"), record_id: id, from: z.enum(userRoles), to: z.enum(userRoles) }),
  z.strictObject({ action: z.literal("AccountStatusChanged"), record_id: id,
    from: z.enum(["Active", "Locked"]), to: z.enum(["Active", "Locked"]) }),
  z.strictObject({ action: z.literal("DepartureStatusChanged"), record_id: id,
    from: z.enum(departureStatuses), to: z.enum(departureStatuses) }),
  z.strictObject({ action: z.literal("MoneyRecorded"), record_id: id,
    table_name: z.enum(["payments", "refunds", "departure_costs", "vehicle_maintenance", "supply_transactions", "stock_receipts"]), amount: z.string().regex(/^(0|[1-9]\d{0,13})$/) }),
  z.strictObject({ action: z.literal("StockReceiptChanged"), record_id: id,
    change: z.enum(["created", "edited", "submitted", "returned", "posted", "deleted"]) }),
  z.strictObject({ action: z.literal("DepartureOwnerChanged"), record_id: id, from: id.nullable(), to: id }),
  z.strictObject({ action: z.literal("DeparturePriceChanged"), record_id: id, from: amount.nullable(), to: amount.nullable() }),
  z.strictObject({ action: z.literal("FarePolicyChanged"), record_id: id }),
  z.strictObject({ action: z.literal("TripPromotionChanged"), record_id: id }),
  z.strictObject({ action: z.literal("VoucherChanged"), record_id: id, change: z.enum(["created", "updated"]) }),
  z.strictObject({ action: z.literal("LeaderAccountCreated"), record_id: id }),
  z.strictObject({ action: z.literal("InternalAccountCreated"), record_id: id, role: z.enum(internalAccountRoles) }),
  z.strictObject({ action: z.literal("InternalAccountUpdated"), record_id: id,
    fields: z.array(z.enum(internalProfileFields)).min(1).max(internalProfileFields.length) }),
  z.strictObject({ action: z.literal("InternalAccountDeleted"), record_id: id, role: z.enum(internalAccountRoles) }),
  z.strictObject({ action: z.literal("CustomerAccountDeleted"), record_id: id }),
  z.strictObject({ action: z.literal("VehicleStatusChanged"), record_id: id,
    from: z.enum(vehicleStatuses), to: z.enum(vehicleStatuses) }),
  z.strictObject({ action: z.literal("TripCreated"), record_id: id, base_price: amount }),
  z.strictObject({ action: z.literal("TripPriceChanged"), record_id: id, from: amount, to: amount }),
  z.strictObject({ action: z.literal("TripAvailabilityChanged"), record_id: id, from: z.boolean(), to: z.boolean() }),
  z.strictObject({ action: z.literal("SupplyItemCreated"), record_id: id }),
  z.strictObject({ action: z.literal("SupplyItemUpdated"), record_id: id }),
  z.strictObject({ action: z.literal("SupplyItemDeleted"), record_id: id }),
  z.strictObject({ action: z.literal("SupplyItemRestored"), record_id: id }),
  z.strictObject({ action: z.literal("SupplierCreated"), record_id: id }),
  z.strictObject({ action: z.literal("SupplierDeleted"), record_id: id }),
  z.strictObject({ action: z.literal("SupplierRestored"), record_id: id }),
  z.strictObject({ action: z.literal("SupplyIssued"), record_id: id, item_id: id, departure_id: id, quantity: id }),
  z.strictObject({ action: z.literal("SupplyReturned"), record_id: id, item_id: id, departure_id: id, quantity: id }),
  z.strictObject({ action: z.literal("SupplyReceived"), record_id: id, item_id: id, quantity: z.number().int().positive() }),
]);
export type AuditEvent = z.infer<typeof eventSchema>;
const cronDepartureEventSchema = z.strictObject({ action: z.literal("DepartureStatusChanged"), record_id: id,
  from: z.literal("Open"), to: z.literal("Closed"), source: z.literal("cron"), reason: z.enum(["deadline", "sold_out"]) });

export function readAuditEvent(description: string) {
  try {
    const value: unknown = JSON.parse(description);
    const cronEvent = cronDepartureEventSchema.safeParse(value);
    if (cronEvent.success) return cronEvent.data;
    const event = eventSchema.safeParse(value);
    return event.success ? event.data : null;
  } catch { return null; }
}

function auditRow(actorId: number, input: AuditEvent) {
  const event = eventSchema.safeParse(input);
  if (!event.success || !id.safeParse(actorId).success) throw new AppError("INVALID_INPUT", 422);
  const value = event.data;
  const table_name = value.action === "MoneyRecorded" ? value.table_name
    : value.action === "StockReceiptChanged" ? "stock_receipts"
    : value.action === "VoucherChanged" ? "vouchers"
    : value.action === "DepartureStatusChanged" || value.action === "DepartureOwnerChanged" || value.action === "DeparturePriceChanged" || value.action === "FarePolicyChanged" ? "departures"
      : value.action === "SettingChanged" ? "system_settings"
      : value.action === "VehicleStatusChanged" ? "vehicles"
      : value.action === "TripCreated" || value.action === "TripPriceChanged" || value.action === "TripAvailabilityChanged" || value.action === "TripPromotionChanged" ? "trips"
        : value.action === "SupplyItemCreated" || value.action === "SupplyItemUpdated" || value.action === "SupplyItemDeleted" || value.action === "SupplyItemRestored" ? "supply_items"
        : value.action === "SupplierCreated" || value.action === "SupplierDeleted" || value.action === "SupplierRestored" ? "suppliers"
          : (value.action === "SupplyReceived" || value.action === "SupplyIssued" || value.action === "SupplyReturned") ? "supply_transactions" : "users";
  return { user_id: actorId, action: value.action, table_name,
    record_id: String(value.record_id), description: JSON.stringify(value) };
}

// Call with the same transaction as the business change. Do not call after commit.
// Allowlisted structured events cannot carry passwords, banking details or request dumps.
export async function writeAudit(tx: AuthDatabase, actorId: number, input: AuditEvent): Promise<void> {
  await insertAudit(tx, auditRow(actorId, input));
}

// One statement for bulk changes, so a large import stays inside the transaction timeout.
export async function writeAudits(tx: AuthDatabase, actorId: number, inputs: AuditEvent[]): Promise<void> {
  if (inputs.length) await insertAudits(tx, inputs.map((input) => auditRow(actorId, input)));
}

// Only this narrowly defined event may be attributed to the scheduler, never to an invented user.
export async function writeCronDeparturesClosed(tx: AuthDatabase, events: { record_id: number; reason: "deadline" | "sold_out" }[]): Promise<void> {
  const parsed = z.array(z.strictObject({ record_id: id, reason: z.enum(["deadline", "sold_out"]) })).min(1).max(50).safeParse(events);
  if (!parsed.success) throw new AppError("INVALID_INPUT", 422);
  const data = parsed.data.map(event => {
    const value = { action: "DepartureStatusChanged", record_id: event.record_id, from: "Open", to: "Closed", source: "cron", reason: event.reason };
    return { user_id: null, action: value.action, table_name: "departures", record_id: String(value.record_id), description: JSON.stringify(value) };
  });
  await insertAudits(tx, data);
}
