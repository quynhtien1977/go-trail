import { getCurrentActor } from "@/server/auth/session";
import { assertSameOrigin, errorResponse, json, readJson } from "@/server/http";
import { promotionService } from "@/server/services/promotions";

export async function POST(request: Request) {
  try {
    const actor = await getCurrentActor();
    assertSameOrigin(request);
    return json(await promotionService.applyTripPromotions(actor, await readJson(request)));
  } catch (error) { return errorResponse(error); }
}
