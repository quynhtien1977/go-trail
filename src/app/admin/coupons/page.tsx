import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BackOfficeShell } from "@/components/accounts/back-office-shell";
import { CouponWorkspacePreview } from "@/components/admin/coupon-workspace-preview";
import { getRouteActor } from "@/server/auth/session";
import { AppError } from "@/server/errors";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Phiếu giảm giá — Go-Trail" };

export default async function AdminCouponsPage() {
  try {
    await getRouteActor("/admin");
  } catch (error) {
    if (error instanceof AppError && error.status === 401) redirect("/staff/login?callbackUrl=/admin/coupons");
    throw error;
  }
  return (
    <BackOfficeShell active="coupons" title="Phiếu giảm giá">
      <CouponWorkspacePreview />
    </BackOfficeShell>
  );
}
