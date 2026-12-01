"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import Link from "next/link";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { buttonOutline } from "@/components/accounts/ui-parts";
import { supplyReadScope, supplyRoleCapabilities } from "@/lib/supply-ui";
import { InventoryCatalog } from "./inventory-catalog";
import { DepartureSuppliesPanel } from "./departure-supplies-panel";

export function SupplyWorkspace({ portal = "staff" }: { portal?: "staff" | "leader" }) {
  const { data, status } = useSession();
  const scope = supplyReadScope(portal, status, data?.user);
  if (status === "loading") return <p role="status" className="py-6 text-sm text-[#5C636A]">Đang tải vật tư…</p>;
  if (!scope) return <div className="space-y-3">
    <h1 className="text-xl font-bold">{status === "unauthenticated" ? "Đăng nhập để xem vật tư" : "Tài khoản này không có quyền xem vật tư"}</h1>
    {status === "unauthenticated" && <Link href={`/staff/login?callbackUrl=/${portal}/supplies`} className="text-sm font-semibold underline">Đăng nhập nội bộ</Link>}
  </div>;
  return <SupplyWorkspaceView key={scope} portal={portal} role={data?.user.role} />;
}

function SupplyWorkspaceView({ portal, role }: { portal: "staff" | "leader"; role?: string }) {
  const capability = supplyRoleCapabilities(role);
  const manage = portal === "staff" && capability.canManageCatalog;
  const [tab, setTab] = useState("catalog");
  return <div className="space-y-5">
    {portal === "staff" && <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-bold sm:text-3xl">{manage ? "Kho vật tư" : "Vật tư theo chuyến"}</h1>
      {manage && <Link href="/staff/supplies/receipts" className={buttonOutline}>Phiếu nhập kho</Link>}
    </div>}
    {manage ? <Tabs value={tab} onValueChange={setTab}>
      <TabsList className="max-w-full" aria-label="Nghiệp vụ vật tư">
        <TabsTrigger value="catalog">Danh mục và tồn kho</TabsTrigger>
        <TabsTrigger value="departures">Theo chuyến</TabsTrigger>
      </TabsList>
      <TabsContent value="catalog" className="mt-4"><InventoryCatalog /></TabsContent>
      <TabsContent value="departures" className="mt-4"><DepartureSuppliesPanel portal={portal} canEdit /></TabsContent>
    </Tabs> : <DepartureSuppliesPanel portal={portal} canEdit={false} />}
  </div>;
}
