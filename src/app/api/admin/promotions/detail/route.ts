import { getCurrentActor } from "@/server/auth/session";
import { errorResponse, json, readQuery } from "@/server/http";
import { promotionService } from "@/server/services/promotions";

export async function GET(request: Request) {
  try {
    const actor = await getCurrentActor();
    return json(await promotionService.getPromotionDetail(actor, readQuery(request)));
  } catch (error) { return errorResponse(error); }
}
