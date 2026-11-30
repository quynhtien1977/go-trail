import { getCurrentActor } from "@/server/auth/session";
import { requireRole } from "@/server/auth/authorization";
import { assertSameOrigin, errorResponse, json, parseId, readJson } from "@/server/http";
import { accountsService } from "@/server/services/accounts";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: Context) {
  try {
    const actor = await getCurrentActor();
    requireRole(actor, ["Admin"]);
    assertSameOrigin(request);
    const { id } = await context.params;
    return json(await accountsService.updateInternalAccount(actor, parseId(id), await readJson(request)));
  } catch (error) { return errorResponse(error); }
}

export async function DELETE(request: Request, context: Context) {
  try {
    const actor = await getCurrentActor();
    requireRole(actor, ["Admin"]);
    assertSameOrigin(request);
    const { id } = await context.params;
    return json(await accountsService.removeInternalAccount(actor, parseId(id)));
  } catch (error) { return errorResponse(error); }
}
