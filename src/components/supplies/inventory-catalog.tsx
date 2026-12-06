"use client";

import { Pagination } from "@/components/ui/pagination";

import { openRecordFromRow, recordRowClass } from "@/components/ui/record-activation";

import { useRef, useState, type FormEvent } from "react";
import Image from "next/image";
import { Download, Plus, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatTile } from "@/components/accounts/ui-parts";
import { Input } from "@/components/ui/input";
import { FilterBar, FilterSelect } from "@/components/ui/filter-actions";
import { SUPPLY_CATEGORY_LABELS, SUPPLY_UNIT_SUGGESTIONS } from "@/lib/supply-ui";
import { formatMoney } from "@/lib/admin-insights-ui";
import { ApiError, errorMessage, supplyApi } from "@/lib/staff-ops-client";
import { createSupplyItemSchema, supplyCategories, type SupplyCategory, type SupplyItemDto } from "@/schemas/inventory";
import { EmptyState, Pill, ResourceView, SelectField, TableShell, useResource } from "@/components/staff-ops/shared";
import { ExportDialog, type ExportScope } from "@/components/data-transfer/export-dialog";
import { SelectionCheckbox } from "@/components/data-transfer/selection-checkbox";
import { SupplyImportDialog } from "@/components/data-transfer/supply-import-dialog";
import { useSelection } from "@/components/data-transfer/use-selection";
import { supplyColumns, toTable } from "@/lib/data-transfer";
import { SupplyActionDialog } from "./supply-action-dialog";
import { RemoveWarehouseRecordDialog } from "./remove-warehouse-record-dialog";

type FormMode = { item?: SupplyItemDto };
const categoryOptions = supplyCategories.map(value => ({ value, label: SUPPLY_CATEGORY_LABELS[value] }));

export function InventoryCatalog() {
  const [category, setCategory] = useState<SupplyCategory | "">("");
  const [status, setStatus] = useState<"true" | "false" | "">("true");
  const [draft, setDraft] = useState({ category, status });
  const [page, setPage] = useState(1);
  const [form, setForm] = useState<FormMode | null>(null);
  const [removing, setRemoving] = useState<SupplyItemDto | null>(null);
  const [notice, setNotice] = useState("");
  const [transfer, setTransfer] = useState<"import" | "export" | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const selection = useSelection(`${category}:${status}`);
  const items = useResource(`inventory:${category}:${status}:${page}`, () =>
    supplyApi.list({ page, category: category || undefined, is_active: status || undefined, include_summary: "true" }));
  const summary = items.data?.summary;
  const lastPage = items.data ? Math.max(1, items.data.pagination.totalPages) : page;
  if (page > lastPage) setPage(lastPage);
  const pageIds = items.data?.items.map(item => item.item_id) ?? [];
  const selectedOnPage = pageIds.filter(id => selection.ids.has(id)).length;

  async function exportTable(scope: ExportScope) {
    const rows = await supplyApi.export(scope === "selected" ? { ids: [...selection.ids] }
      : scope === "filter" ? { category: category || undefined, is_active: status ? status === "true" : undefined } : {});
    return toTable(supplyColumns, rows);
  }

  return <div className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <p className="max-w-xl text-sm text-[#3D4E66]">Thêm vật tư vào danh mục trước khi lập phiếu nhập. Tồn kho tăng khi phiếu được duyệt.</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="min-h-11" onClick={() => setTransfer("import")}><Upload aria-hidden="true" /> Nhập dữ liệu</Button>
        <Button type="button" variant="outline" className="min-h-11" onClick={() => setTransfer("export")}><Download aria-hidden="true" /> Xuất dữ liệu</Button>
        <Button ref={addButton} type="button" variant="brand" className="min-h-11 shrink-0" onClick={() => setForm({})}><Plus aria-hidden="true" /> Thêm vật tư</Button>
      </div>
    </div>
    <div role="group" aria-label="Tóm tắt kho vật tư" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <StatTile label="Tổng vật tư" value={summary ? summary.active + summary.inactive : null} loading={items.loading} />
      <StatTile label="Đang dùng" value={summary?.active ?? null} tone="success" loading={items.loading} />
      <StatTile label="Tồn thấp" value={summary?.low_stock ?? null} tone={summary?.low_stock ? "danger" : undefined} loading={items.loading} />
      <StatTile label="Ngừng sử dụng" value={summary?.inactive ?? null} loading={items.loading} />
    </div>
    <FilterBar label="Lọc kho vật tư" onApply={() => { setCategory(draft.category); setStatus(draft.status); setPage(1); }}
      onReset={() => { setDraft({ category: "", status: "" }); setCategory(""); setStatus(""); setPage(1); }}>
      <FilterSelect id="stock-category" label="Nhóm vật tư" value={draft.category}
        onChange={event => setDraft({ ...draft, category: event.target.value as SupplyCategory | "" })}
        options={[{ value: "", label: "Tất cả nhóm" }, ...categoryOptions]} />
      <FilterSelect id="stock-status" label="Trạng thái" value={draft.status}
        onChange={event => setDraft({ ...draft, status: event.target.value as typeof status })}
        options={[{ value: "", label: "Tất cả trạng thái" }, { value: "true", label: "Đang dùng" }, { value: "false", label: "Ngừng sử dụng" }]} />
    </FilterBar>
    {notice && <p role="status" className="text-sm font-semibold text-[#186734]">{notice}</p>}
    <ResourceView resource={items} loadingLabel="Đang tải danh mục vật tư…" errorTitle="Không tải được danh mục vật tư"
      isEmpty={data => data.items.length === 0} empty={<EmptyState title="Không có vật tư trong danh sách" message="Thử đổi bộ lọc hoặc thêm vật tư." />}>
      {data => <>
        <ul className="space-y-3 lg:hidden" aria-label="Danh mục và tồn kho vật tư">
          {data.items.map(item => <li key={item.item_id} className={`rounded-[8px] border border-[#D8E2EF] bg-white p-3 ${recordRowClass}`}
            onClick={openRecordFromRow}>
            <div className="flex items-center gap-3">
              <label className="-m-2 flex size-11 shrink-0 cursor-pointer items-center justify-center">
                <SelectionCheckbox label={`Chọn ${item.name}`} checked={selection.ids.has(item.item_id)}
                  onChange={checked => selection.toggle([item.item_id], checked)} />
              </label>
              {item.image_url && <Image src={item.image_url} alt="" width={56} height={56} unoptimized
                className="size-14 shrink-0 rounded-[6px] border border-[#E8EEF8] bg-white object-contain" />}
              <div className="min-w-0"><p className="wrap-anywhere font-semibold text-[#263449]">{item.name}</p>
                <p className="mt-1 text-xs text-[#3D4E66]">{SUPPLY_CATEGORY_LABELS[item.category]}</p></div>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
              <div><dt className="text-xs text-[#3D4E66]">Đơn giá</dt>
                <dd className="mt-1 font-semibold tabular-nums text-[#263449]">{item.unit_price === null ? "Chưa có giá" : `${formatMoney(item.unit_price)} / ${item.unit}`}</dd></div>
              <div><dt className="text-xs text-[#3D4E66]">Tồn kho</dt>
                <dd className="mt-1 font-semibold tabular-nums text-[#263449]">{item.on_hand} {item.unit}</dd></div>
            </dl>
            <div className="mt-3 flex items-center justify-between gap-2">
              <InventoryStatus item={item} />
              <InventoryRecordActions item={item} onEdit={() => setForm({ item })} onRemove={() => setRemoving(item)} />
            </div>
          </li>)}
        </ul>
        <div className="hidden lg:block"><TableShell tableClassName="min-w-[660px] text-sm">
            <caption className="sr-only">Danh mục và tồn kho vật tư</caption>
            <thead className="border-b border-[#163669] bg-[#1A4280] text-xs font-semibold text-white"><tr>
              <th scope="col" className="w-10 p-3"><SelectionCheckbox label="Chọn tất cả vật tư trên trang"
                checked={pageIds.length > 0 && selectedOnPage === pageIds.length} indeterminate={selectedOnPage > 0 && selectedOnPage < pageIds.length}
                onChange={checked => selection.toggle(pageIds, checked)} /></th>
              <th scope="col" className="p-3 font-semibold">Vật tư</th><th scope="col" className="p-3 font-semibold">Nhóm</th>
              <th scope="col" className="p-3 text-right font-semibold">Đơn giá</th>
              <th scope="col" className="p-3 text-right font-semibold">Tồn kho</th><th scope="col" className="p-3 font-semibold">Trạng thái</th>
              <th scope="col" className="p-3 text-right font-semibold">Thao tác</th>
            </tr></thead>
            <tbody className="divide-y divide-[#E8EEF8]">{data.items.map(item => (
              <tr key={item.item_id} className={`bg-white even:bg-[#F7FAFE] hover:bg-[#EEF4FC] ${recordRowClass}`} onClick={openRecordFromRow}>
                <td className="p-3" data-record-actions><SelectionCheckbox label={`Chọn ${item.name}`} checked={selection.ids.has(item.item_id)}
                  onChange={checked => selection.toggle([item.item_id], checked)} /></td>
                <th scope="row" className="p-3 font-semibold text-[#263449]">
                  <div className="flex items-center gap-3">
                    {item.image_url && <Image src={item.image_url} alt="" width={56} height={56} unoptimized
                      className="size-14 shrink-0 rounded-[6px] border border-[#E8EEF8] bg-white object-contain" />}
                    {item.name}
                  </div>
                </th>
                <td className="p-3 text-[#263449]">{SUPPLY_CATEGORY_LABELS[item.category]}</td>
                <td className="p-3 text-right tabular-nums text-[#263449]">{item.unit_price === null ? "Chưa có giá" : `${formatMoney(item.unit_price)} / ${item.unit}`}</td>
                <td className="p-3 text-right tabular-nums text-[#263449]">{item.on_hand} {item.unit}</td>
                <td className="p-3"><InventoryStatus item={item} /></td>
                <td className="p-3 text-right">
                  <InventoryRecordActions item={item} onEdit={() => setForm({ item })} onRemove={() => setRemoving(item)} />
                </td>
              </tr>
            ))}</tbody>
        </TableShell></div>
        <Pagination label="Phân trang vật tư" noun="vật tư" {...data.pagination} onChange={setPage} disabled={items.loading} />
      </>}
    </ResourceView>
    {transfer === "import" && <SupplyImportDialog onClose={() => setTransfer(null)}
      onDone={message => { setTransfer(null); setNotice(message); items.reload(); }} />}
    {transfer === "export" && <ExportDialog title="Xuất vật tư" noun="vật tư" filePrefix="vat-tu"
      selectedCount={selection.ids.size} hasFilter={Boolean(category || status)} load={exportTable}
      onClose={() => setTransfer(null)} onDone={message => { setTransfer(null); setNotice(message); }} />}
    {form && <InventoryForm mode={form} onClose={() => setForm(null)} onSaved={message => { setForm(null); setNotice(message); items.reload(); }} />}
    {removing && <RemoveWarehouseRecordDialog title="Xóa vật tư" description={`Xóa ${removing.name} khỏi danh mục?`}
      conflictMessage="Vật tư đã có phiếu nhập hoặc giao dịch kho. Bạn có thể chuyển sang Ngừng sử dụng."
      onClose={() => setRemoving(null)} onRemove={async () => {
        await supplyApi.remove(removing.item_id);
        selection.toggle([removing.item_id], false);
        setNotice(`Đã xóa ${removing.name}.`);
        setRemoving(null);
        items.reload();
        requestAnimationFrame(() => addButton.current?.focus({ preventScroll: true }));
      }} />}
  </div>;
}

function InventoryRecordActions({ item, onEdit, onRemove }: { item: SupplyItemDto; onEdit: () => void; onRemove: () => void }) {
  return <div className="inline-flex items-center gap-2" data-record-actions>
    <Button type="button" size="sm" variant="outline" data-record aria-label={`Sửa ${item.name}`} onClick={onEdit}>Sửa</Button>
    <Button type="button" size="sm" variant="outline" className="text-[#C62828] hover:bg-[#FFEBEE] hover:text-[#C62828]"
      aria-label={`Xóa ${item.name}`} onClick={onRemove}>Xóa</Button>
  </div>;
}

function InventoryStatus({ item }: { item: SupplyItemDto }) {
  return !item.is_active ? <Pill color="gray">Ngừng sử dụng</Pill>
    : item.on_hand <= 0 ? <Pill color="red">Hết hàng</Pill>
    : item.low_stock_threshold !== null && item.on_hand <= item.low_stock_threshold ? <Pill color="amber">Sắp hết</Pill>
    : <Pill color="green">Còn hàng</Pill>;
}

export function InventoryForm({ mode, onClose, onSaved }: { mode: FormMode; onClose: () => void; onSaved: (message: string, item: SupplyItemDto) => void }) {
  const item = mode.item;
  const [category, setCategory] = useState<SupplyCategory>(item?.category ?? "Drink");
  const [active, setActive] = useState(item?.is_active ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [imageError, setImageError] = useState("");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    setError("");
    setImageError("");
    setBusy(true);
    try {
      const threshold = String(data.get("threshold") ?? "").trim();
      const imageUrl = String(data.get("image_url") ?? "").trim();
      const unitPrice = String(data.get("unit_price") ?? "").trim();
      const parsed = createSupplyItemSchema.safeParse({ name: data.get("name"), category, unit: data.get("unit"),
        image_url: imageUrl || null, unit_price: unitPrice || null, low_stock_threshold: threshold ? Number(threshold) : null });
      if (!parsed.success) {
        const photoIssue = parsed.error.issues.find(issue => issue.path[0] === "image_url");
        if (photoIssue) setImageError(photoIssue.message);
        if (parsed.error.issues.some(issue => issue.path[0] !== "image_url")) {
          setError("Kiểm tra tên, đơn vị, đơn giá và ngưỡng cảnh báo.");
        }
        return;
      }
      const saved = await supplyApi.save(item?.item_id ?? null, item ? { ...parsed.data, is_active: active } : parsed.data);
      onSaved(item ? "Đã cập nhật vật tư." : "Đã thêm vật tư.", saved);
    } catch (cause) {
      setError(cause instanceof ApiError && cause.code === "RESOURCE_CONFLICT"
        ? "Tên vật tư đã được sử dụng. Kiểm tra lại rồi thử lại."
        : errorMessage(cause));
    } finally { setBusy(false); }
  }

  return <SupplyActionDialog title={item ? "Chỉnh sửa vật tư" : "Thêm vật tư"} onClose={onClose} busy={busy}>
    <form method="post" onSubmit={save} className="space-y-4" aria-busy={busy}>
        <Input id="stock-name" name="name" label="Tên vật tư" defaultValue={item?.name} maxLength={100} required />
        <SelectField id="stock-item-category" label="Nhóm vật tư" value={category} onChange={value => setCategory(value as SupplyCategory)} options={categoryOptions} />
        <Input id="stock-unit" name="unit" label="Đơn vị tính" list={item ? undefined : "stock-units"} defaultValue={item?.unit} maxLength={50} required
          readOnly={!!item} className={item ? "bg-zinc-100 text-zinc-600" : undefined}
          helperText={item ? "Đơn vị tính được cố định từ lúc tạo vật tư." : "Chọn đúng đơn vị đếm; sau khi tạo sẽ không thể đổi."} />
        <Input id="stock-price" name="unit_price" label="Đơn giá vật tư (₫)" inputMode="numeric" maxLength={14}
          defaultValue={item?.unit_price ?? ""} helperText="Giá cho một đơn vị tính; để trống nếu chưa có giá." />
        <Input id="stock-image" name="image_url" type="url" label="URL ảnh vật tư" defaultValue={item?.image_url ?? ""} maxLength={2048}
          error={imageError} onChange={() => setImageError("")}
          placeholder="https://website.com/hinh-vat-tu.jpg"
          helperText="Dán liên kết trực tiếp tới ảnh HTTPS công khai, không phải link trang sản phẩm. Hỗ trợ ảnh Supabase và website khác." />
        <datalist id="stock-units">{SUPPLY_UNIT_SUGGESTIONS.map(unit => <option key={unit} value={unit} />)}</datalist>
        <Input id="stock-threshold" name="threshold" label="Ngưỡng cảnh báo tồn" type="number" min={0} max={2147483647}
          defaultValue={item?.low_stock_threshold ?? ""} helperText="Để trống nếu chỉ muốn báo khi hết hàng." />
        {item && <SelectField id="stock-active" label="Trạng thái" value={String(active)} onChange={value => setActive(value === "true")}
          options={[{ value: "true", label: "Đang dùng" }, { value: "false", label: "Ngừng sử dụng" }]} />}
      {error && <p role="alert" className="text-sm text-[#C62828]">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Hủy</Button>
        <Button type="submit" variant="brand" isLoading={busy}>Lưu vật tư</Button>
      </div>
    </form>
  </SupplyActionDialog>;
}
