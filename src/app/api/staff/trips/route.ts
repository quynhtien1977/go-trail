import { getCurrentActor } from "@/server/auth/session";
import { requireRole } from "@/server/auth/authorization";
import { assertSameOrigin, errorResponse, json, readQuery } from "@/server/http";
import { catalogService } from "@/server/services/catalog";
import { readTripWrite } from "@/server/trip-cover";

export async function GET(request: Request) {
  try {
    const actor = await getCurrentActor();
    requireRole(actor, ["RouteMgr"]);
    return json(await catalogService.listManagedTrips(actor, readQuery(request)));
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const actor = await getCurrentActor();
    requireRole(actor, ["RouteMgr"]);
    assertSameOrigin(request);
    return json(await catalogService.createTrip(actor, ...await readTripWrite(request)), 201);
  } catch (error) { return errorResponse(error); }
}
