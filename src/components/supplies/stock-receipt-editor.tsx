"use client";

import { useRef, useState, type FormEvent } from "react";
import { Package } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AssetSelectField, type AssetOption } from "@/components/staff-ops/asset-select-field";
import { Pager, TextAreaField, useResource } from "@/components/staff-ops/shared";
import { Notice } from "@/components/accounts/ui-parts";
import { formatMoney } from "@/lib/admin-insights-ui";
import { generateSupplyIdempotencyKey } from "@/lib/supply-ui";
import { supplyApi } from "@/lib/staff-ops-client";
import { createStockReceiptSchema, updateStockReceiptSchema, type StockReceiptDetail } from "@/schemas/stock-receipt";
import { SupplyActionDialog } from "./supply-action-dialog";
import { request } from "@/lib/customer-account-ui";

const endpoint = "/api/staff/supplies/receipts";
type Line = { key: number; item: AssetOption | null; quantity: string; cost: string };
const blankLine = (key: number): Line => ({ key, item: null, quantity: "1", cost: "" });

export function StockReceiptEditor({ receipt, onClose, onSaved, onError }: {
  receipt?: StockReceiptDetail; onClose: () => void; onSaved: (receipt: StockReceiptDetail) => void; onError: (error: unknown) => string;
}) {
  const [lines, setLines] = useState<Line[]>(receipt?.lines.map((line, key) => ({
    key, item: { value: String(line.item_id), label: line.item_name, detail: line.unit },
    quantity: String(line.quantity), cost: line.unit_cost,
  })) ?? [blankLine(0)]);
  const lineCount = useRef(lines.length);
  const attempt = useRef<{ body: string; key: string } | null>(null);
  const [note, setNote] = useState(receipt?.note ?? "");
  const [adjustment, setAdjustment] = useState(receipt?.adjustment ?? "0");
  const [catalogPage, setCatalogPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const catalog = useResource(`stock-receipt-items:${catalogPage}`, () => supplyApi.list({ page: catalogPage, pageSize: 30, is_active: "true" }));
  const options = (catalog.data?.items ?? []).map(item => ({ value: String(item.item_id), label: item.name,
    detail: item.unit, imageUrl: item.image_url }));
  const validAmounts = lines.every(line => /^\d{1,14}$/.test(line.cost) && /^\d{1,7}$/.test(line.quantity)) && /^-?\d{1,14}$/.test(adjustment);
  const calculated = validAmounts ? lines.reduce((result, line) =>
    result + BigInt(line.cost) * BigInt(line.quantity), BigInt(adjustment)).toString() : null;

  function changeLine(key: number, patch: Partial<Line>) {
    setLines(current => current.map(line => line.key === key ? { ...line, ...patch } : line));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const value = (key: string) => String(form.get(key) ?? "").trim();
    const fields = {
      supplier_name: value("supplier"), supplier_tax_id: value("tax") || null, invoice_number: value("invoice"),
      invoice_date: value("date"), invoice_total: value("total"), adjustment, note,
      lines: lines.map(line => ({ item_id: Number(line.item?.value ?? ""), quantity: Number(line.quantity), unit_cost: line.cost })),
    };
    const fingerprint = JSON.stringify(fields);
    const key = attempt.current?.body === fingerprint ? attempt.current.key : generateSupplyIdempotencyKey();
    const parsed = receipt ? updateStockReceiptSchema.safeParse({ ...fields, version: receipt.version })
      : createStockReceiptSchema.safeParse({ ...fields, idempotency_key: key });
    if (!parsed.success || calculated !== fields.invoice_total ||
      new Set(fields.lines.map(line => line.item_id)).size !== fields.lines.length) {
      setError("Kiểm tra thông tin hóa đơn, vật tư trùng và số tiền sau điều chỉnh.");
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

  return <SupplyActionDialog title={receipt ? `Sửa phiếu nhập #${receipt.receipt_id}` : "Lập phiếu nhập kho"} onClose={onClose} busy={busy}>
    <form method="post" className="space-y-4" onSubmit={save} aria-busy={busy}>
      <fieldset disabled={busy} className="space-y-4">
        <legend className="font-bold">Hóa đơn nhà cung cấp</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input name="supplier" label="Nhà cung cấp" required maxLength={160} defaultValue={receipt?.supplier_name} />
          <Input name="tax" label="Mã số thuế nhà cung cấp" maxLength={32} defaultValue={receipt?.supplier_tax_id ?? ""} />
          <Input name="invoice" label="Ký hiệu và số hóa đơn" required maxLength={80} defaultValue={receipt?.invoice_number} />
          <Input name="date" label="Ngày hóa đơn" type="date" required defaultValue={receipt?.invoice_date} />
        </div>
        <div className="space-y-2">
          <h3 className="font-bold">Vật tư nhập</h3>
          {catalog.error && <Notice tone="danger" title="Không tải được danh mục"
            action={<Button type="button" variant="outline" onClick={catalog.reload}>Thử lại</Button>} />}
          {catalog.data && <Pager label="Danh mục vật tư" {...catalog.data.pagination} disabled={catalog.loading} onChange={setCatalogPage} />}
          {lines.map((line, index) => {
            const choices = line.item && !options.some(option => option.value === line.item?.value)
              ? [line.item, ...options] : options;
            return <div key={line.key} className="grid gap-2 rounded-[5px] border border-neutral-200 p-3 sm:grid-cols-2">
              <AssetSelectField id={`receipt-item-${line.key}`} label={`Vật tư dòng ${index + 1}`} value={line.item?.value ?? ""}
                icon={Package} required disabled={busy || catalog.loading}
                placeholder={catalog.loading ? "Đang tải vật tư…" : choices.length ? "Chọn vật tư" : "Chưa có vật tư để chọn"}
                onChange={itemId => changeLine(line.key, { item: choices.find(option => option.value === itemId) ?? null })}
                options={choices} />
              <Input id={`receipt-quantity-${line.key}`} label={`Số lượng dòng ${index + 1}`} type="number" min={1} max={1_000_000} required
                value={line.quantity} onChange={event => changeLine(line.key, { quantity: event.target.value })} />
              <Input id={`receipt-cost-${line.key}`} label={`Đơn giá dòng ${index + 1} (₫)`} inputMode="numeric" maxLength={14} required
                value={line.cost} onChange={event => changeLine(line.key, { cost: event.target.value })} />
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
        <div className="grid gap-3 sm:grid-cols-2">
          <Input id="receipt-adjustment" label="Điều chỉnh hóa đơn (₫)" inputMode="text" maxLength={15} required value={adjustment}
            onChange={event => setAdjustment(event.target.value)} helperText="Phí hoặc thuế bổ sung ghi dương, chiết khấu ghi âm." />
          <Input name="total" label="Tổng tiền trên hóa đơn (₫)" inputMode="numeric" maxLength={14} required defaultValue={receipt?.invoice_total} />
        </div>
        {calculated !== null && <p className="text-sm font-semibold">Tổng sau điều chỉnh {formatMoney(calculated)}</p>}
        <TextAreaField id="receipt-note" label="Ghi chú" value={note} onChange={setNote} maxLength={500} />
      </fieldset>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Đóng</Button>
        <Button type="submit" variant="brand" isLoading={busy}>Lưu phiếu</Button>
      </div>
    </form>
  </SupplyActionDialog>;
}
