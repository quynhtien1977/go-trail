import { getCurrentActor } from "@/server/auth/session";
import { requireRole } from "@/server/auth/authorization";
import { assertSameOrigin, errorResponse, json, readJson, readQuery } from "@/server/http";
import { expenseService } from "@/server/services/expenses";

export async function GET(request: Request) {
  try {
    const actor = await getCurrentActor();
    requireRole(actor, ["Admin"]);
    const query = readQuery(request);
    if ("year" in query) return json(await expenseService.readStaffFees(actor, query));
    return json(await expenseService.readDepartureExpenses(actor, query));
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const actor = await getCurrentActor();
    requireRole(actor, ["Admin"]);
    assertSameOrigin(request);
    return json(await expenseService.recordDepartureExpense(actor, await readJson(request)), 201);
  } catch (error) { return errorResponse(error); }
}
