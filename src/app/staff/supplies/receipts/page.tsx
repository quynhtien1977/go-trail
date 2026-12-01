import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BackOfficeShell } from "@/components/accounts/back-office-shell";
import { StockReceiptWorkspace } from "@/components/supplies/stock-receipt-workspace";
import { requireRole } from "@/server/auth/authorization";
import { getRouteActor } from "@/server/auth/session";
import { AppError } from "@/server/errors";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Phiếu nhập kho — Go-Trail" };

export default async function StockReceiptsPage() {
  try {
    requireRole(await getRouteActor("/staff"), ["HRMgr"]);
  } catch (error) {
    if (error instanceof AppError && error.status === 401) redirect("/staff/login?callbackUrl=/staff/supplies/receipts");
    throw error;
  }
  return <BackOfficeShell active="receipts" title="Phiếu nhập kho"><StockReceiptWorkspace /></BackOfficeShell>;
}
