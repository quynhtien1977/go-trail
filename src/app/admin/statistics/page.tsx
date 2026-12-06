import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BackOfficeShell } from "@/components/accounts/back-office-shell";
import { AdminDashboard } from "@/components/admin/admin-dashboard";
import { getRouteActor } from "@/server/auth/session";
import { AppError } from "@/server/errors";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Thống kê — Go-Trail" };

export default async function AdminStatisticsPage() {
  try {
    await getRouteActor("/admin");
  } catch (error) {
    if (error instanceof AppError && error.status === 401) redirect("/staff/login?callbackUrl=/admin/statistics");
    throw error;
  }

  return (
    <BackOfficeShell active="statistics" title="Thống kê">
      <AdminDashboard section="statistics" />
    </BackOfficeShell>
  );
}
