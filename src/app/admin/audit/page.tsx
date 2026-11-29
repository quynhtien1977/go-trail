import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getRouteActor } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { BackOfficeShell } from "@/components/accounts/back-office-shell";
import { AuditLog } from "@/components/admin/audit-log";

export const metadata: Metadata = { title: "Nhật ký hoạt động — Go-Trail" };
export const dynamic = "force-dynamic";

// Q04 audit log: Admin only. Re-verify the session on the server before rendering, then read GET /api/admin/audit.
export default async function AdminAuditPage() {
  try {
    await getRouteActor("/admin");
  } catch (error) {
    if (error instanceof AppError && error.status === 401) redirect("/staff/login?callbackUrl=/admin/audit");
    throw error;
  }

  return (
    <BackOfficeShell active="audit" title="Nhật ký hoạt động">
      <AuditLog />
    </BackOfficeShell>
  );
}
