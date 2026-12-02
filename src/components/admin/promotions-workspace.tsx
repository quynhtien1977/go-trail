"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Dialog } from "@base-ui/react/dialog";
import { CalendarDays, ChevronRight, Plus, TicketPercent, Users, X } from "lucide-react";
import type { Page } from "@/schemas/catalog";
import type { PromotionRow } from "@/schemas/promotions";
import { filterControlClass, filterToolbarClass } from "@/components/ui/filter-toolbar";
import { FarePromotionEditor } from "./fare-promotion-editor";
import { VoucherPromotionEditor } from "./voucher-promotion-editor";

const kinds = {
  sale: { name: "Giảm giá tuyến trekking", hint: "Đặt giá ưu đãi cho tuyến trong thời gian xác định.", icon: CalendarDays },
  group: { name: "Giảm khi mua nhiều ghế", hint: "Đặt mức giảm theo số ghế khách mua cùng đơn trên tuyến.", icon: Users },
  voucher: { name: "Voucher", hint: "Tạo mã khách nhập khi thanh toán.", icon: TicketPercent },
};
const states = { active: "Đang áp dụng", upcoming: "Chưa bắt đầu", expired: "Đã kết thúc", paused: "Tạm dừng", exhausted: "Hết lượt", unavailable: "Không khả dụng" };
type Editor = { kind: keyof typeof kinds; id?: number };

export function PromotionsWorkspace({ data, filters, initialEdit }: {
  data: Page<PromotionRow>; filters: string; initialEdit?: Editor;
}) {
  const router = useRouter();
  const [choose, setChoose] = useState(false);
  const [editor, setEditor] = useState<Editor | undefined>(initialEdit);
  const [notice, setNotice] = useState("");
  const trigger = useRef<HTMLElement | null>(null);
  const create = useRef<HTMLButtonElement>(null);
  const params = new URLSearchParams(filters);
  const { page, totalItems, totalPages } = data.pagination;
  function pageHref(next: number) {
    const url = new URLSearchParams(filters);
    url.set("page", String(next));
    return "/admin/promotions?" + url;
  }
  function close(saved = false) {
    setEditor(undefined);
    if (initialEdit) window.history.replaceState(null, "", "/admin/promotions" + (filters ? "?" + filters : ""));
    if (saved) { setNotice("Đã lưu khuyến mãi."); router.refresh(); }
    requestAnimationFrame(() => (trigger.current?.isConnected ? trigger.current : create.current)?.focus());
  }
  return <div className="space-y-5">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-bold sm:text-3xl">Khuyến mãi</h1>
      <button ref={create} onClick={event => { trigger.current = event.currentTarget; setChoose(true); }}
        className="inline-flex min-h-11 items-center gap-2 rounded-md bg-brand-yellow px-4 font-bold text-black"><Plus size={17} />Tạo khuyến mãi</button>
    </header>
    {notice && <p role="status" className="text-sm font-semibold text-forest-dark">{notice}</p>}
    <form action="/admin/promotions" className={filterToolbarClass + " grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-[2fr_1fr_1fr_auto]"}>
      <label className="grid gap-1 text-sm font-semibold">Tìm kiếm<input className={filterControlClass} type="search" name="q" maxLength={100} defaultValue={params.get("q") ?? ""} placeholder="Mã voucher hoặc tên tuyến" /></label>
      <label className="grid gap-1 text-sm font-semibold">Loại khuyến mãi<select name="type" className={filterControlClass} defaultValue={params.get("type") ?? ""}><option value="">Tất cả loại</option>{Object.entries(kinds).map(([key, item]) => <option key={key} value={key}>{item.name}</option>)}</select></label>
      <label className="grid gap-1 text-sm font-semibold">Trạng thái<select name="status" className={filterControlClass} defaultValue={params.get("status") ?? ""}><option value="">Tất cả trạng thái</option>{Object.entries(states).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <button className="min-h-11 rounded-md border border-neutral-400 px-4 text-sm font-bold">Áp dụng</button>
    </form>
    <section className="rounded-md border border-neutral-200 bg-white">
      <div className="flex items-center justify-between gap-3 border-b p-4"><h2 className="font-semibold">{totalItems} khuyến mãi</h2>
        {(params.has("q") || params.has("status") || params.has("type")) && <Link href="/admin/promotions" className="text-sm font-semibold text-forest-dark underline">Xóa bộ lọc</Link>}</div>
      <table className="block w-full text-left text-sm lg:table">
        <thead className="hidden bg-neutral-50 text-neutral-600 lg:table-header-group"><tr>{["Khuyến mãi", "Loại", "Áp dụng cho", "Trạng thái", "Hiệu lực", ""].map(label => <th key={label} scope="col" className="p-3">{label || <span className="sr-only">Thao tác</span>}</th>)}</tr></thead>
        <tbody className="block divide-y lg:table-row-group">{data.items.map(row => <tr key={row.type + row.id} className="grid gap-1 p-4 lg:table-row">
          <th scope="row" className="break-words lg:p-3"><div>{row.title}</div><div className="font-normal text-neutral-600">{row.detail}</div></th>
          <td className="lg:p-3">{kinds[row.type].name}</td><td className="lg:p-3">{row.scope}</td>
          <td className="lg:p-3"><span className={"inline-block rounded px-2 py-1 text-xs font-semibold " + (row.status === "active" ? "bg-green-50 text-forest-dark" : "bg-neutral-100 text-neutral-700")}>{states[row.status]}</span></td>
          <td className="text-neutral-600 lg:p-3">{row.period}</td>
          <td className="lg:p-3"><button aria-label={(row.editable ? "Chỉnh sửa " : "Xem ") + kinds[row.type].name + " · " + row.scope + " · " + row.title} className="min-h-11 font-semibold text-forest-dark underline" onClick={event => { trigger.current = event.currentTarget; setEditor({ kind: row.type, id: row.id }); }}>{row.editable ? "Chỉnh sửa" : "Xem"}</button></td>
        </tr>)}</tbody>
      </table>
      {!data.items.length && <p className="p-6 text-sm text-neutral-600">{totalItems ? "Trang này không còn khuyến mãi." : "Không tìm thấy khuyến mãi phù hợp."}</p>}
      {(totalPages > 1 || page > 1) && <nav aria-label="Phân trang khuyến mãi" className="flex items-center justify-end gap-4 border-t p-3 text-sm">
        {page > 1 && <Link href={pageHref(Math.min(page - 1, totalPages || 1))}>Trang trước</Link>}<span>Trang {page} / {totalPages || 1}</span>{page < totalPages && <Link href={pageHref(page + 1)}>Trang sau</Link>}</nav>}
    </section>
    <Dialog.Root open={choose} onOpenChange={setChoose}><Dialog.Portal>
      <Dialog.Backdrop className="fixed inset-0 z-40 bg-black/45" /><Dialog.Popup finalFocus={create} className="fixed left-1/2 top-1/2 z-50 w-[min(30rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-xl border bg-white p-5 shadow-xl">
        <div className="flex items-center justify-between"><Dialog.Title className="text-lg font-bold">Tạo khuyến mãi</Dialog.Title><Dialog.Close aria-label="Đóng" className="grid size-11 place-items-center"><X size={18}/></Dialog.Close></div>
        {Object.entries(kinds).map(([key, { name, hint, icon: Icon }]) => <button key={key} onClick={() => { setChoose(false); setEditor({ kind: key as Editor["kind"] }); }} className="flex w-full items-center gap-3 border-t py-4 text-left hover:bg-neutral-50">
          <Icon className="shrink-0 text-forest-dark" size={21}/><span className="flex-1"><strong>{name}</strong><span className="block text-sm text-neutral-600">{hint}</span></span><ChevronRight size={16}/></button>)}
      </Dialog.Popup></Dialog.Portal></Dialog.Root>
    {editor?.kind === "voucher" && <VoucherPromotionEditor id={editor.id} onClose={() => close()} onSaved={() => close(true)} />}
    {editor && editor.kind !== "voucher" && <FarePromotionEditor kind={editor.kind} tripId={editor.id} onClose={() => close()} onSaved={() => close(true)} />}
  </div>;
}
