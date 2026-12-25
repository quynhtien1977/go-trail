import { getCurrentActor } from "@/server/auth/session";
import { requireRole } from "@/server/auth/authorization";
import { errorResponse, json, parseId } from "@/server/http";
import { seatMapService } from "@/server/services/seat-map";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: Context) {
  try {
    const actor = await getCurrentActor();
    requireRole(actor, ["RouteMgr", "HRMgr"]);
    const { id } = await context.params;
    return json(await seatMapService.readManagedSeatMap(actor, parseId(id)));
  } catch (error) { return errorResponse(error); }
}
