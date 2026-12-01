import { getCurrentActor } from "@/server/auth/session";
import { assertSameOrigin, errorResponse, json, readJson } from "@/server/http";
import { accountsService } from "@/server/services/accounts";

export async function GET() {
  try {
    const actor = await getCurrentActor();
    return json(await accountsService.readCurrentProfile(actor));
  } catch (error) { return errorResponse(error); }
}

export async function PATCH(request: Request) {
  try {
    const actor = await getCurrentActor();
    assertSameOrigin(request);
    return json(await accountsService.updateCustomerProfile(actor, await readJson(request)));
  } catch (error) { return errorResponse(error); }
}
