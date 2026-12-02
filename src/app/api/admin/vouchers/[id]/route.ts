import { getCurrentActor } from "@/server/auth/session";
import { assertSameOrigin, errorResponse, json, parseId, readJson } from "@/server/http";
import { voucherService } from "@/server/services/vouchers";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const actor = await getCurrentActor();
    const { id } = await context.params;
    return json(await voucherService.readManagedVoucher(actor, parseId(id)));
  } catch (error) { return errorResponse(error); }
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const actor = await getCurrentActor();
    assertSameOrigin(request);
    const { id } = await context.params;
    return json(await voucherService.edit(actor, parseId(id), await readJson(request)));
  } catch (error) { return errorResponse(error); }
}
