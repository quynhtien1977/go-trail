import { getCurrentActor } from "@/server/auth/session";
import { requireRole } from "@/server/auth/authorization";
import { assertSameOrigin, errorResponse, json, readJson } from "@/server/http";
import { supplierService } from "@/server/services/suppliers";

export async function GET() {
  try {
    const actor = await getCurrentActor();
    requireRole(actor, ["HRMgr"]);
    return json(await supplierService.listSuppliers(actor));
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const actor = await getCurrentActor();
    requireRole(actor, ["HRMgr"]);
    assertSameOrigin(request);
    return json(await supplierService.createSupplier(actor, await readJson(request)), 201);
  } catch (error) { return errorResponse(error); }
}
