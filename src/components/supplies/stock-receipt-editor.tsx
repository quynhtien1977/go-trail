"use client";

import { Pagination } from "@/components/ui/pagination";

import { useRef, useState, type FormEvent } from "react";
import { Package } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AssetSelectField, type AssetOption } from "@/components/staff-ops/asset-select-field";
import { SelectField, TextAreaField, useResource } from "@/components/staff-ops/shared";
import { Notice } from "@/components/accounts/ui-parts";
import { formatMoney } from "@/lib/admin-insights-ui";
import { generateSupplyIdempotencyKey } from "@/lib/supply-ui";
import { supplyApi } from "@/lib/staff-ops-client";
import { createStockReceiptSchema, updateStockReceiptSchema, type StockReceiptDetail } from "@/schemas/stock-receipt";
import { SupplyActionDialog } from "./supply-action-dialog";
import { InventoryForm } from "./inventory-catalog";
import { request } from "@/lib/customer-account-ui";
import type { SupplierDto } from "@/schemas/suppliers";
import { SupplierDialog } from "./supplier-dialog";

const endpoint = "/api/staff/supplies/receipts";
type Line = { key: number; item: AssetOption | null; quantity: string; cost: string; currentPrice: string | null };
const blankLine = (key: number): Line => ({ key, item: null, quantity: "1", cost: "", currentPrice: null });

export function StockReceiptEditor({ receipt, onClose, onSaved, onError }: {
  receipt?: StockReceiptDetail; onClose: () => void; onSaved: (receipt: StockReceiptDetail) => void; onError: (error: unknown) => string;
}) {
  const [lines, setLines] = useState<Line[]>(receipt?.lines.map((line, key) => ({
    key, item: { value: String(line.item_id), label: line.item_name, detail: line.unit },
    quantity: String(line.quantity), cost: line.unit_cost, currentPrice: null,
  })) ?? [blankLine(0)]);
  const lineCount = useRef(lines.length);
  const attempt = useRef<{ body: string; key: string } | null>(null);
  const [note, setNote] = useState(receipt?.note ?? "");
  const [supplierId, setSupplierId] = useState(receipt?.supplier_id ? String(receipt.supplier_id) : "");
  const [addingSupplier, setAddingSupplier] = useState(false);
  const adjustment = receipt?.adjustment ?? "0";
  const [catalogPage, setCatalogPage] = useState(1);
  const [newItemForLine, setNewItemForLine] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const catalog = useResource(`stock-receipt-items:${catalogPage}`, () => supplyApi.list({ page: catalogPage, pageSize: 30, is_active: "true" }));
  const suppliers = useResource("receipt-suppliers", () => request<SupplierDto[]>("/api/staff/supplies/suppliers"));
  const options = (catalog.data?.items ?? []).map(item => ({ value: String(item.item_id), label: item.name,
    detail: item.unit, imageUrl: item.image_url }));
  const validAmounts = lines.every(line => /^\d{1,14}$/.test(line.cost) && /^\d{1,7}$/.test(line.quantity)) && /^-?\d{1,14}$/.test(adjustment);
  const calculated = validAmounts ? lines.reduce((result, line) =>
    result + BigInt(line.cost) * BigInt(line.quantity), BigInt(adjustment)).toString() : null;

  function changeLine(key: number, patch: Partial<Line>) {
    setLines(current => current.map(line => line.key === key ? { ...line, ...patch } : line));
    setError("");
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = {
      supplier_id: supplierId ? Number(supplierId) : null,
      supplier_name: supplierId || receipt?.supplier_id ? null : receipt?.supplier_name ?? null,
      supplier_tax_id: supplierId || receipt?.supplier_id ? null : receipt?.supplier_tax_id ?? null,
      invoice_number: receipt?.invoice_number ?? null, invoice_date: receipt?.invoice_date ?? null,
      invoice_total: calculated ?? "", adjustment, note,
      lines: lines.map(line => ({ item_id: Number(line.item?.value ?? ""), quantity: Number(line.quantity), unit_cost: line.cost })),
    };
    const fingerprint = JSON.stringify(fields);
    const key = attempt.current?.body === fingerprint ? attempt.current.key : generateSupplyIdempotencyKey();
    const parsed = receipt ? updateStockReceiptSchema.safeParse({ ...fields, version: receipt.version })
      : createStockReceiptSchema.safeParse({ ...fields, idempotency_key: key });
    if (!parsed.success || calculated !== fields.invoice_total ||
      new Set(fields.lines.map(line => line.item_id)).size !== fields.lines.length) {
      setError("Kiểm tra số lượng, giá vật tư và các dòng trùng trước khi lưu.");
      return;
    }
    attempt.current = { body: fingerprint, key };
    setBusy(true);
    setError("");
    try {
      onSaved(await request<StockReceiptDetail>(receipt ? `${endpoint}/${receipt.receipt_id}` : endpoint,
        undefined, parsed.data, receipt ? "PATCH" : "POST"));
    } catch (cause) {
      setError(onError(cause));
    } finally { setBusy(false); }
  }

  return <>
  <SupplyActionDialog title={receipt ? `Sửa phiếu nhập #${receipt.receipt_id}` : "Lập phiếu nhập kho"} onClose={onClose} busy={busy}>
    <form method="post" className="space-y-4" onSubmit={save} onChange={() => setError("")} aria-busy={busy}>
      <fieldset disabled={busy} className="space-y-4">
        <legend className="font-bold">Vật tư nhập</legend>
        <div className="flex flex-wrap items-end gap-2">
          <SelectField id="receipt-supplier" label="Nhà cung cấp" value={supplierId} onChange={setSupplierId}
            options={[{ value: "", label: "Chưa chọn nhà cung cấp" }, ...(suppliers.data ?? []).map(s => ({ value: String(s.supplier_id), label: s.name }))]} />
          <Button type="button" variant="outline" onClick={() => setAddingSupplier(true)}>Thêm nhà cung cấp</Button>
        </div>
        {suppliers.error && <Notice tone="danger" title="Không tải được nhà cung cấp"
          action={<Button type="button" variant="outline" onClick={suppliers.reload}>Thử lại</Button>} />}
        <div className="space-y-2">
          <p className="text-sm text-[#3D4E66]">Chọn vật tư và số lượng; có thể thay đổi giá nhập lần này.</p>
          {catalog.error && <Notice tone="danger" title="Không tải được danh mục"
            action={<Button type="button" variant="outline" onClick={catalog.reload}>Thử lại</Button>} />}
          {catalog.data && <Pagination label="Phân trang danh mục vật tư" noun="vật tư" {...catalog.data.pagination} disabled={catalog.loading} onChange={setCatalogPage} />}
          {lines.map((line, index) => {
            const choices = line.item && !options.some(option => option.value === line.item?.value)
              ? [line.item, ...options] : options;
            const currentPrice = catalog.data?.items.find(item => String(item.item_id) === line.item?.value)?.unit_price ?? line.currentPrice;
            return <div key={line.key} className="grid gap-2 rounded-[8px] border border-[#D8E2EF] bg-[#F3F6FB]/50 p-3 sm:grid-cols-2">
              <div className="space-y-2">
                <AssetSelectField id={`receipt-item-${line.key}`} label={`Vật tư dòng ${index + 1}`} value={line.item?.value ?? ""}
                  icon={Package} required disabled={busy || catalog.loading}
                  placeholder={catalog.loading ? "Đang tải vật tư…" : choices.length ? "Chọn vật tư" : "Chưa có vật tư để chọn"}
                  onChange={itemId => {
                    const price = catalog.data?.items.find(item => String(item.item_id) === itemId)?.unit_price ?? null;
                    changeLine(line.key, { item: choices.find(option => option.value === itemId) ?? null, currentPrice: price, cost: price ?? "" });
                  }}
                  options={choices} />
                <Button type="button" variant="outline" size="sm" onClick={() => setNewItemForLine(line.key)}>
                  Thêm vật tư mới
                </Button>
              </div>
              <Input id={`receipt-quantity-${line.key}`} label={`Số lượng dòng ${index + 1}`} type="number" min={1} max={1_000_000} required
                value={line.quantity} onChange={event => changeLine(line.key, { quantity: event.target.value })} />
              <Input id={`receipt-cost-${line.key}`} label={`Đơn giá dòng ${index + 1} (₫)`} inputMode="numeric" maxLength={14} required
                value={line.cost} onChange={event => changeLine(line.key, { cost: event.target.value })}
                helperText={!line.item ? "Chọn vật tư để xem đơn giá."
                  : `${currentPrice === null ? "Vật tư chưa có giá hiện tại." : `Giá hiện tại: ${formatMoney(currentPrice)} / ${line.item.detail ?? "đơn vị"}.`} Giá nhập sẽ cập nhật sau khi duyệt.`} />
              {/^\d{1,14}$/.test(line.cost) && /^\d{1,7}$/.test(line.quantity) &&
                <p className="self-end text-sm font-semibold tabular-nums">
                  Thành tiền dòng {index + 1}: {formatMoney(BigInt(line.cost) * BigInt(line.quantity))}
                </p>}
              {lines.length > 1 && <Button type="button" variant="outline" className="self-end sm:justify-self-end"
                aria-label={`Bỏ dòng ${index + 1}`} onClick={() => setLines(current => current.filter(item => item.key !== line.key))}>Bỏ dòng</Button>}
            </div>;
          })}
          <Button type="button" variant="outline" disabled={lines.length >= 30}
            onClick={() => {
              const added = blankLine(lineCount.current++);
              setLines(current => [...current, added]);
            }}>Thêm dòng vật tư</Button>
        </div>
        {calculated !== null && <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm font-semibold text-[#263449]">Tổng tiền {formatMoney(calculated)}</p>
          {adjustment !== "0" && <p className="text-xs text-[#3D4E66]">Gồm điều chỉnh trên phiếu cũ: {formatMoney(adjustment)}</p>}
        </div>}
        <TextAreaField id="receipt-note" label="Ghi chú" value={note} onChange={setNote} maxLength={500} />
      </fieldset>
      {error && <p role="alert" className="text-sm text-[#C62828]">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Đóng</Button>
        <Button type="submit" variant="brand" isLoading={busy}>Lưu phiếu</Button>
      </div>
    </form>
  </SupplyActionDialog>
  {newItemForLine !== null && <InventoryForm mode={{}} onClose={() => setNewItemForLine(null)}
    onSaved={(_message, item) => {
      changeLine(newItemForLine, { item: { value: String(item.item_id), label: item.name, detail: item.unit, imageUrl: item.image_url },
        cost: item.unit_price ?? "", currentPrice: item.unit_price });
      setNewItemForLine(null);
      catalog.reload();
    }} />}
  {addingSupplier && <SupplierDialog onClose={() => setAddingSupplier(false)} onSaved={supplier => {
    suppliers.setData([...(suppliers.data ?? []).filter(item => item.supplier_id !== supplier.supplier_id), supplier]);
    setSupplierId(String(supplier.supplier_id)); setAddingSupplier(false); suppliers.reload();
  }} />}
  </>;
}
