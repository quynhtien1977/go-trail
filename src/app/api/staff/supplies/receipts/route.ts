import { getCurrentActor } from "@/server/auth/session";
import { requireRole } from "@/server/auth/authorization";
import { assertSameOrigin, errorResponse, json, readJson, readQuery } from "@/server/http";
import { stockReceiptService } from "@/server/services/stock-receipts";

export async function GET(request: Request) {
  try {
    const actor = await getCurrentActor();
    requireRole(actor, ["HRMgr"]);
    return json(await stockReceiptService.listStockReceipts(actor, readQuery(request)));
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const actor = await getCurrentActor();
    assertSameOrigin(request);
    return json(await stockReceiptService.createReceiptDraft(actor, await readJson(request)), 201);
  } catch (error) { return errorResponse(error); }
}
