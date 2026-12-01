import { getCurrentActor } from "@/server/auth/session";
import { assertSameOrigin, errorResponse, json, readJson } from "@/server/http";
import { voucherService } from "@/server/services/vouchers";

export async function GET() {
  try { return json(await voucherService.listManagedVouchers(await getCurrentActor())); }
  catch (error) { return errorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const actor = await getCurrentActor();
    assertSameOrigin(request);
    return json(await voucherService.create(actor, await readJson(request)), 201);
  } catch (error) { return errorResponse(error); }
}
