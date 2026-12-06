import { getCurrentActor } from "@/server/auth/session";
import { assertSameOrigin, errorResponse, json, parseId, readJson } from "@/server/http";
import { promotionService } from "@/server/services/promotions";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  try {
    const actor = await getCurrentActor();
    return json(await promotionService.getTripPromotion(actor, parseId((await params).id)));
  } catch (error) { return errorResponse(error); }
}

export async function PATCH(request: Request, { params }: Context) {
  try {
    const actor = await getCurrentActor();
    assertSameOrigin(request);
    return json(await promotionService.patchTripPromotion(actor, parseId((await params).id), await readJson(request)));
  } catch (error) { return errorResponse(error); }
}
