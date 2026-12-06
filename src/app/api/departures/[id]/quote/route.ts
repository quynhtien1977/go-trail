import { getCurrentActor } from "@/server/auth/session";
import { getTrustedClientIp } from "@/server/auth/client-source";
import { assertSameOrigin, errorResponse, json, parseId, readJson } from "@/server/http";
import { bookingService } from "@/server/services/bookings";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const actor = await getCurrentActor();
    assertSameOrigin(request);
    const { id } = await context.params;
    return json(await bookingService.quoteSeats(actor, parseId(id), await readJson(request), getTrustedClientIp(request.headers)));
  } catch (error) { return errorResponse(error); }
}
