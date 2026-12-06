"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AccountClientError, request } from "@/lib/customer-account-ui";
import { createSupplierSchema, type SupplierDto } from "@/schemas/suppliers";
import { SupplyActionDialog } from "./supply-action-dialog";

export function SupplierDialog({ onClose, onSaved }: { onClose: () => void; onSaved: (supplier: SupplierDto) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const parsed = createSupplierSchema.safeParse({ name: form.get("name"), website_url: String(form.get("website_url") ?? "").trim() || null });
    if (!parsed.success) { setError("Kiểm tra tên và địa chỉ website của nhà cung cấp."); return; }
    setBusy(true);
    setError("");
    try {
      onSaved(await request<SupplierDto>("/api/staff/supplies/suppliers", undefined, parsed.data, "POST"));
    } catch (cause) {
      setError(cause instanceof AccountClientError && cause.status === 409
        ? "Tên nhà cung cấp đã có trong danh sách." : "Không thể thêm nhà cung cấp. Vui lòng thử lại.");
    } finally { setBusy(false); }
  }

  return <SupplyActionDialog title="Thêm nhà cung cấp" onClose={onClose} busy={busy}>
    <form onSubmit={save} className="space-y-4" aria-busy={busy}>
      <Input name="name" label="Tên nhà cung cấp" required maxLength={160} />
      <Input name="website_url" label="Website" type="url" maxLength={2048} helperText="Không bắt buộc." />
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Hủy</Button>
        <Button type="submit" variant="brand" isLoading={busy}>Lưu nhà cung cấp</Button>
      </div>
    </form>
  </SupplyActionDialog>;
}
