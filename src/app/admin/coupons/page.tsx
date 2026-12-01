import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BackOfficeShell } from "@/components/accounts/back-office-shell";
import { CouponWorkspacePreview } from "@/components/admin/coupon-workspace-preview";
import { getRouteActor } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { voucherService } from "@/server/services/vouchers";
import { catalogService } from "@/server/services/catalog";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Phiếu giảm giá — Go-Trail" };

export default async function AdminCouponsPage() {
  let actor;
  try {
    actor = await getRouteActor("/admin");
  } catch (error) {
    if (error instanceof AppError && error.status === 401) redirect("/staff/login?callbackUrl=/admin/coupons");
    throw error;
  }
  const [vouchers, first] = await Promise.all([
    voucherService.listManagedVouchers(actor), catalogService.listManagedTrips(actor, { pageSize: "50" }),
  ]);
  const trips = first.items.map(({ trip_id, name }) => ({ trip_id, name }));
  for (let page = 2; page <= first.pagination.totalPages; page++) {
    const result = await catalogService.listManagedTrips(actor, { page: String(page), pageSize: "50" });
    trips.push(...result.items.map(({ trip_id, name }) => ({ trip_id, name })));
  }
  return (
    <BackOfficeShell active="coupons" title="Phiếu giảm giá">
      <CouponWorkspacePreview vouchers={vouchers} trips={trips} />
    </BackOfficeShell>
  );
}
