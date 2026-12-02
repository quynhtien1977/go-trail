import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BackOfficeShell } from "@/components/accounts/back-office-shell";
import { DepartureExpenseWorkspace } from "@/components/admin/departure-expense-workspace";
import { getRouteActor } from "@/server/auth/session";
import { AppError } from "@/server/errors";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Chi phí — Go-Trail" };

export default async function AdminExpensesPage() {
  try {
    await getRouteActor("/admin");
  } catch (error) {
    if (error instanceof AppError && error.status === 401) redirect("/staff/login?callbackUrl=/admin/expenses");
    throw error;
  }
  return (
    <BackOfficeShell active="expenses" title="Chi phí vận hành">
      <DepartureExpenseWorkspace />
    </BackOfficeShell>
  );
}
