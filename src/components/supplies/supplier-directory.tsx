"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { useRef, useState } from "react";
import { Notice, SkeletonRows, StatTile } from "@/components/accounts/ui-parts";
import { useLoad } from "@/components/accounts/use-load";
import { Button } from "@/components/ui/button";
import { FilterBar } from "@/components/ui/filter-actions";
import { filterControlClass, filterFieldClass } from "@/components/ui/filter-toolbar";
import { request } from "@/lib/customer-account-ui";
import type { SupplierDto } from "@/schemas/suppliers";
import { SupplierDialog } from "./supplier-dialog";
import { RemoveWarehouseRecordDialog } from "./remove-warehouse-record-dialog";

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
  const [draftSearch, setDraftSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<SupplierDto | null>(null);
  const [notice, setNotice] = useState("");
  const addButton = useRef<HTMLButtonElement>(null);
  const rows = suppliers.state.phase === "ready" ? suppliers.state.data : null;
  const visible = rows?.filter(row => row.name.toLocaleLowerCase("vi").includes(search.trim().toLocaleLowerCase("vi")));

  return <div className="space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-bold text-[#263449]">Nhà cung cấp</h1>
      <Button ref={addButton} variant="brand" onClick={() => setAdding(true)}>Thêm nhà cung cấp</Button>
    </header>
    <div className="grid gap-3 sm:grid-cols-2">
      <StatTile label="Nhà cung cấp đang dùng" value={rows?.length ?? null} loading={suppliers.state.phase === "loading"} />
      <StatTile label="Có website" value={rows?.filter(row => row.website_url).length ?? null} loading={suppliers.state.phase === "loading"} />
    </div>
    <FilterBar label="Lọc nhà cung cấp" onApply={() => setSearch(draftSearch.trim())}
      onReset={() => { setDraftSearch(""); setSearch(""); }}>
      <label className={filterFieldClass} htmlFor="supplier-search">Tên nhà cung cấp
        <input id="supplier-search" type="search" className={filterControlClass} value={draftSearch} onChange={event => setDraftSearch(event.target.value)} />
      </label>
    </FilterBar>
    {suppliers.state.phase === "loading" && <SkeletonRows />}
    {notice && <p role="status" className="text-sm font-semibold text-[#186734]">{notice}</p>}
    {suppliers.state.phase === "error" && <Notice tone="danger" title="Không tải được nhà cung cấp" action={<Button onClick={suppliers.reload}>Thử lại</Button>} />}
    {visible && <section aria-label="Danh sách nhà cung cấp" className="divide-y divide-[#E8EEF8] rounded-[8px] border border-[#D8E2EF] bg-white">
      {visible.length === 0 && <p className="p-4 text-sm text-[#3D4E66]">Không có nhà cung cấp phù hợp.</p>}
      {visible.map(row => <div key={row.supplier_id} className="flex flex-wrap items-center justify-between gap-3 p-4 hover:bg-[#EEF4FC]">
        <div className="min-w-0"><h2 className="wrap-anywhere font-semibold text-[#263449]">{row.name}</h2>
          {row.website_url && <p className="wrap-anywhere text-sm text-[#3D4E66]">{row.website_url}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Link className="inline-flex min-h-11 items-center text-sm font-semibold text-[#2458A6] underline underline-offset-4 hover:text-[#1A4280]"
            href={"/staff/supplies/receipts?supplier_id=" + row.supplier_id}>Xem phiếu nhập<span className="sr-only"> của {row.name}</span></Link>
          <Button type="button" variant="outline" size="sm" className="text-[#C62828] hover:bg-[#FFEBEE] hover:text-[#C62828]"
            aria-label={`Xóa ${row.name}`} onClick={() => setRemoving(row)}>Xóa</Button>
        </div>
      </div>)}
    </section>}
    {adding && <SupplierDialog onClose={() => setAdding(false)} onSaved={() => { setAdding(false); setDraftSearch(""); setSearch(""); suppliers.reload(); }} />}
    {removing && <RemoveWarehouseRecordDialog title="Xóa nhà cung cấp"
      description={`Xóa ${removing.name} khỏi danh sách chọn nhà cung cấp?`}
      conflictMessage="Nhà cung cấp còn phiếu chưa hoàn tất. Kiểm tra danh sách phiếu nhập trước khi xóa."
      onClose={() => setRemoving(null)} onRemove={async () => {
        await request(`/api/staff/supplies/suppliers/${removing.supplier_id}`, undefined, undefined, "DELETE");
        setNotice(`Đã xóa ${removing.name}.`);
        setRemoving(null);
        suppliers.reload();
        requestAnimationFrame(() => addButton.current?.focus({ preventScroll: true }));
      }} />}
  </div>;
}
