"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { useState } from "react";
import { Notice, SkeletonRows, StatTile } from "@/components/accounts/ui-parts";
import { useLoad } from "@/components/accounts/use-load";
import { Button } from "@/components/ui/button";
import { filterControlClass, filterGridClass } from "@/components/ui/filter-toolbar";
import { request } from "@/lib/customer-account-ui";
import type { SupplierDto } from "@/schemas/suppliers";
import { SupplierDialog } from "./supplier-dialog";

export function SupplierDirectory() {
  const { data, status } = useSession();
  if (status === "loading") return <SkeletonRows />;
  if (data?.user?.role !== "Admin" && data?.user?.role !== "HRMgr") {
    return <Notice tone="danger" title="Bạn không có quyền xem nhà cung cấp" />;
  }
  return <Directory key={data.user.user_id + ":" + data.user.auth_version} />;
}

function Directory() {
  const suppliers = useLoad<SupplierDto[]>("suppliers", signal => request("/api/staff/supplies/suppliers", signal));
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const rows = suppliers.state.phase === "ready" ? suppliers.state.data : null;
  const visible = rows?.filter(row => row.name.toLocaleLowerCase("vi").includes(search.trim().toLocaleLowerCase("vi")));

  return <div className="space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-bold text-[#263449]">Nhà cung cấp</h1>
      <Button variant="brand" onClick={() => setAdding(true)}>Thêm nhà cung cấp</Button>
    </header>
    <div className="grid gap-3 sm:grid-cols-2">
      <StatTile label="Nhà cung cấp đang dùng" value={rows?.length ?? null} loading={suppliers.state.phase === "loading"} />
      <StatTile label="Có website" value={rows?.filter(row => row.website_url).length ?? null} loading={suppliers.state.phase === "loading"} />
    </div>
    <div role="search" className={filterGridClass}>
      <label className="grid gap-1 text-sm font-semibold text-[#263449]" htmlFor="supplier-search">Tên nhà cung cấp
        <input id="supplier-search" type="search" className={filterControlClass} value={search} onChange={event => setSearch(event.target.value)} />
      </label>
    </div>
    {suppliers.state.phase === "loading" && <SkeletonRows />}
    {suppliers.state.phase === "error" && <Notice tone="danger" title="Không tải được nhà cung cấp" action={<Button onClick={suppliers.reload}>Thử lại</Button>} />}
    {visible && <section aria-label="Danh sách nhà cung cấp" className="divide-y divide-[#E8EEF8] rounded-[8px] border border-[#D8E2EF] bg-white">
      {visible.length === 0 && <p className="p-4 text-sm text-[#3D4E66]">Không có nhà cung cấp phù hợp.</p>}
      {visible.map(row => <div key={row.supplier_id} className="flex flex-wrap items-center justify-between gap-3 p-4 hover:bg-[#EEF4FC]">
        <div className="min-w-0"><h2 className="wrap-anywhere font-semibold text-[#263449]">{row.name}</h2>
          {row.website_url && <p className="wrap-anywhere text-sm text-[#3D4E66]">{row.website_url}</p>}
        </div>
        <Link className="inline-flex min-h-11 items-center text-sm font-semibold text-[#2458A6] underline underline-offset-4 hover:text-[#1A4280]"
          href={"/staff/supplies/receipts?supplier_id=" + row.supplier_id}>Xem phiếu nhập<span className="sr-only"> của {row.name}</span></Link>
      </div>)}
    </section>}
    {adding && <SupplierDialog onClose={() => setAdding(false)} onSaved={() => { setAdding(false); setSearch(""); suppliers.reload(); }} />}
  </div>;
}
