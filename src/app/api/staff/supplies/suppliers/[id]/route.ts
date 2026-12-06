import { requireRole } from "@/server/auth/authorization";
import { getCurrentActor } from "@/server/auth/session";
import { assertSameOrigin, errorResponse, json, parseId } from "@/server/http";
import { supplierService } from "@/server/services/suppliers";

type Context = { params: Promise<{ id: string }> };

export async function DELETE(request: Request, context: Context) {
  try {
    const actor = await getCurrentActor();
    requireRole(actor, ["HRMgr"]);
    assertSameOrigin(request);
    return json(await supplierService.removeSupplier(actor, parseId((await context.params).id)));
  } catch (error) { return errorResponse(error); }
}
