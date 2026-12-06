import { staffDeparturesQuerySchema } from "@/schemas/departure";
import { getCurrentActor } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { errorResponse, json, readQuery } from "@/server/http";
import { departureService } from "@/server/services/departures";

export async function GET(request: Request) {
  try {
    const actor = await getCurrentActor();
    const raw = readQuery(request);
    const parsed = staffDeparturesQuerySchema.safeParse(raw);
    if (!parsed.success) throw new AppError("INVALID_INPUT", 422);
    const { scope, ...rest } = raw;
    if (scope === "manage") {
      return json(await departureService.listAllManagedDepartures(actor, rest));
    }
    return json(await departureService.listDepartureOptions(actor, rest));
  } catch (error) { return errorResponse(error); }
}
