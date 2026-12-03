import { getCurrentActor } from "@/server/auth/session";
import { requireRole } from "@/server/auth/authorization";
import { assertSameOrigin, errorResponse, json, readJson } from "@/server/http";
import { inventoryService } from "@/server/services/inventory";

// 1,000 rows of catalog fields fit well within 1 MB.
export async function POST(request: Request) {
  try {
    const actor = await getCurrentActor();
    requireRole(actor, ["HRMgr"]);
    assertSameOrigin(request);
    return json(await inventoryService.importSupplyItems(actor, await readJson(request, 1048576)), 201);
  } catch (error) { return errorResponse(error); }
}
