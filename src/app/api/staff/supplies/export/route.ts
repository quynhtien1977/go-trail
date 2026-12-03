import { getCurrentActor } from "@/server/auth/session";
import { requireRole } from "@/server/auth/authorization";
import { assertSameOrigin, errorResponse, json, readJson } from "@/server/http";
import { inventoryService } from "@/server/services/inventory";

// POST keeps filters and chosen ids out of URLs and access logs.
export async function POST(request: Request) {
  try {
    const actor = await getCurrentActor();
    requireRole(actor, ["HRMgr"]);
    assertSameOrigin(request);
    return json(await inventoryService.exportSupplyItems(actor, await readJson(request, 16384)));
  } catch (error) { return errorResponse(error); }
}
