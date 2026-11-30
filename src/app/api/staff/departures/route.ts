import { getCurrentActor } from "@/server/auth/session";
import { errorResponse, json, readQuery } from "@/server/http";
import { departureService } from "@/server/services/departures";

export async function GET(request: Request) {
  try {
    const actor = await getCurrentActor();
    return json(await departureService.listDepartureOptions(actor, readQuery(request)));
  } catch (error) { return errorResponse(error); }
}
