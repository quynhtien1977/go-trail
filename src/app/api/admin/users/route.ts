import { getCurrentActor } from "@/server/auth/session";
import { requireRole } from "@/server/auth/authorization";
import { assertSameOrigin, errorResponse, json, readJson, readQuery } from "@/server/http";
import { adminService } from "@/server/services/admin";
import { accountsService } from "@/server/services/accounts";

export async function GET(request: Request) {
  try {
    const actor = await getCurrentActor();
    requireRole(actor, ["Admin"]);
    return json(await adminService.listUsers(actor, readQuery(request))); }
  catch (error) { return errorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const actor = await getCurrentActor();
    requireRole(actor, ["Admin"]);
    assertSameOrigin(request);
    return json(await accountsService.createInternalAccount(actor, await readJson(request)), 201);
  } catch (error) { return errorResponse(error); }
}
