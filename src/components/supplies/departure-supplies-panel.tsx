"use client";

import { Pagination } from "@/components/ui/pagination";

import { useRef, useState, type FormEvent } from "react";
import { Package, PackagePlus, RefreshCw, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { filterToolbarClass } from "@/components/ui/filter-toolbar";
import { departureOptionLabel, StaffDepartureSelect } from "@/components/staff-ops/departure-select";
import { AssetSelectField } from "@/components/staff-ops/asset-select-field";
import { EmptyState, ErrorState, ResourceView, SelectField, TableShell, TextAreaField, useResource } from "@/components/staff-ops/shared";
import { assignmentApi, departureApi, errorMessage, supplyApi } from "@/lib/staff-ops-client";
import { generateSupplyIdempotencyKey } from "@/lib/supply-ui";
import type { DepartureOptionDto } from "@/schemas/departure";
import { movementSchema, type DepartureSupplySummaryDto, type MovementInput } from "@/schemas/inventory";
import { SupplyActionDialog } from "./supply-action-dialog";

type BalanceItem = DepartureSupplySummaryDto["items"][number];
type Action = { type: "issue" } | { type: "return"; item: BalanceItem };

export function DepartureSuppliesPanel({ portal, canEdit, initialDeparture }: {
  portal: "staff" | "leader"; canEdit: boolean; initialDeparture?: string;
}) {
  const [selection, setSelection] = useState<DepartureOptionDto | string | null>(initialDeparture ?? null);
  const leader = useResource(portal === "leader" ? "leader-supply-departures" : null, departureApi.leaderOptions);
  const departure = typeof selection === "string"
    ? leader.data?.find(item => String(item.departure_id) === selection) ?? null
    : selection;
  return <div className="space-y-4">
    <div className={filterToolbarClass}>
      {portal === "leader" ? <>
        <SelectField id="supply-departure" label="Chọn chuyến" value={departure ? String(departure.departure_id) : ""}
          onChange={id => setSelection(id || null)}
          disabled={leader.loading || !!leader.error || !leader.data?.length}
          options={[{ value: "", label: leader.loading ? "Đang tải chuyến…" : leader.data?.length ? "Chọn chuyến được phân công" : "Chưa có chuyến được phân công" },
            ...(leader.data ?? []).map(item => ({ value: String(item.departure_id), label: departureOptionLabel(item) }))]} />
        {leader.error && <ErrorState title="Không tải được danh sách chuyến" message={leader.error} onRetry={leader.reload} />}
      </> : <StaffDepartureSelect id="supply-departure" value={departure} onSelect={setSelection} />}
    </div>
    {departure ? <DepartureBalance key={departure.departure_id} portal={portal} departure={departure} canEdit={canEdit} />
      : <EmptyState title="Chưa chọn chuyến" message="Chọn một chuyến để xem số vật tư đã cấp và đã hoàn nhập." />}
  </div>;
}

function DepartureBalance({ portal, departure, canEdit }: { portal: "staff" | "leader"; departure: DepartureOptionDto; canEdit: boolean }) {
  const isStaffPortal = portal === "staff";
  const id = departure.departure_id;
  const result = useResource(`departure-supplies:${id}`, () => supplyApi.forDeparture(id));
  const [form, setForm] = useState<Action | null>(null);
  const [notice, setNotice] = useState("");
  const canIssue = canEdit && ["Draft", "Open", "Closed", "Confirmed", "Running"].includes(departure.status);

  return <div className="space-y-4">
    {!isStaffPortal && <div className="flex justify-end">
      <Button type="button" variant="outline" className="min-h-11" onClick={result.reload} disabled={result.loading}>
        <RefreshCw aria-hidden="true" /> Làm mới vật tư
      </Button>
    </div>}
    {canIssue && <div className="flex justify-end"><Button type="button" variant="brand" disabled={result.loading || !!result.error}
      onClick={() => setForm({ type: "issue" })}><PackagePlus aria-hidden="true" /> Cấp vật tư</Button></div>}
    {notice && <p role="status" className="text-sm font-semibold text-[#186734]">{notice}</p>}
    <ResourceView resource={result} loadingLabel="Đang tải vật tư của chuyến…" errorTitle="Không tải được vật tư của chuyến"
      isEmpty={data => data.items.length === 0} empty={<EmptyState title="Chuyến này chưa được cấp vật tư" />}>
      {data => <TableShell tableClassName="block text-sm sm:table sm:min-w-[480px]">
          <caption className="sr-only">Vật tư đã cấp theo chuyến. Cấp ròng bằng số đã cấp trừ số đã hoàn nhập.</caption>
          <thead className={isStaffPortal
            ? "sr-only border-b border-[#163669] bg-[#1A4280] text-xs font-semibold text-white sm:not-sr-only"
            : "sr-only border-b border-neutral-200 bg-neutral-50 sm:not-sr-only"}><tr>
            <th scope="col" className="p-3 font-semibold">Vật tư</th><th scope="col" className="p-3 text-right font-semibold">Đã cấp</th>
            <th scope="col" className="p-3 text-right font-semibold">Đã hoàn nhập</th><th scope="col" className="p-3 text-right font-semibold">Cấp ròng</th>
            {canEdit && <th scope="col" className="p-3 text-right font-semibold">Thao tác</th>}
          </tr></thead>
          <tbody className={isStaffPortal ? "block divide-y divide-[#E8EEF8] sm:table-row-group" : "block divide-y divide-neutral-200 sm:table-row-group"}>
            {data.items.map(item => <tr key={item.item_id} className={isStaffPortal ? "grid grid-cols-3 bg-white p-3 even:bg-[#F7FAFE] hover:bg-[#EEF4FC] sm:table-row sm:p-0" : "grid grid-cols-3 p-3 sm:table-row sm:p-0"}>
            <th scope="row" className={isStaffPortal ? "col-span-3 pb-2 font-semibold text-[#263449] sm:p-3" : "col-span-3 pb-2 font-semibold sm:p-3"}>{item.name} <span className={isStaffPortal ? "block text-xs font-normal text-[#3D4E66]" : "block text-xs font-normal text-[#5C636A]"}>{item.unit}</span></th>
            <td className="text-left tabular-nums sm:p-3 sm:text-right">
              <span aria-hidden="true" className="block text-xs text-[#5C636A] sm:hidden">Đã cấp</span>{item.issued}
            </td>
            <td className="text-left tabular-nums sm:p-3 sm:text-right">
              <span aria-hidden="true" className="block text-xs text-[#5C636A] sm:hidden">Hoàn nhập</span>{item.returned}
            </td>
            <td className="text-left font-semibold tabular-nums sm:p-3 sm:text-right">
              <span aria-hidden="true" className="block text-xs font-normal text-[#5C636A] sm:hidden">Cấp ròng</span>{item.remaining}
            </td>
            {canEdit && <td className="col-span-3 pt-2 text-right sm:p-3">{item.remaining > 0 && <Button type="button" variant="outline" size="sm"
              aria-label={`Hoàn nhập ${item.name}`} onClick={() => setForm({ type: "return", item })}><Undo2 aria-hidden="true" /> Hoàn nhập</Button>}</td>}
          </tr>)}</tbody>
      </TableShell>}
    </ResourceView>
    {form && <MovementForm action={form} departure={departure} balance={result.data}
      onClose={() => setForm(null)} onSaved={() => { setForm(null); result.reload(); setNotice(form.type === "issue" ? "Đã cấp vật tư cho chuyến." : "Đã hoàn nhập vật tư dư."); }} />}
  </div>;
}

function MovementForm({ action, departure, balance, onClose, onSaved }: {
  action: Action; departure: DepartureOptionDto; balance: DepartureSupplySummaryDto | undefined;
  onClose: () => void; onSaved: () => void;
}) {
  const [itemPage, setItemPage] = useState(1);
  const catalog = useResource(action.type === "issue" ? `issue-catalog:${itemPage}` : null,
    () => supplyApi.list({ page: itemPage, is_active: "true" }));
  const assignments = useResource(`supply-recipients:${departure.departure_id}`, () => assignmentApi.read(departure.departure_id));
  const [itemId, setItemId] = useState("");
  const [recipient, setRecipient] = useState("");
  const [quantity, setQuantity] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const attempt = useRef<MovementInput | null>(null);
  const items = catalog.data?.items ?? [];
  const chosen = action.type === "issue" ? items.find(item => String(item.item_id) === itemId) : action.item;
  const maximum = chosen && Math.min("remaining" in chosen ? chosen.remaining : chosen.on_hand, 1_000_000);
  const netIssued = balance?.items.find(item => item.item_id === chosen?.item_id)?.remaining ?? 0;
  const recipients = new Map<number, string>();
  for (const person of assignments.data?.vehicles.flatMap(vehicle => vehicle.staff) ?? []) {
    recipients.set(person.staff_id, person.full_name);
  }
  if (action.type === "return") {
    for (const person of (balance?.issued_recipients ?? []).filter(person => person.item_id === action.item.item_id)) recipients.set(person.staff_id, person.full_name);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !chosen) return;
    const parsed = movementSchema.safeParse({ item_id: chosen.item_id, recipient_staff_id: Number(recipient), quantity: Number(quantity),
      note, idempotency_key: attempt.current?.idempotency_key ?? generateSupplyIdempotencyKey() });
    if (!parsed.success) { setError("Chọn vật tư, nhân sự, số lượng và điền ghi chú trước khi lưu."); return; }
    const input = attempt.current ?? parsed.data;
    attempt.current = input;
    setBusy(true);
    setError("");
    try {
      await supplyApi.move(departure.departure_id, action.type, input);
      onSaved();
    } catch (cause) {
      const known = typeof cause === "object" && cause !== null && "status" in cause && typeof cause.status === "number" && cause.status >= 400 && cause.status < 500;
      if (known) { attempt.current = null; setUncertain(false); setError(errorMessage(cause)); }
      else { setUncertain(true); setError("Chưa nhận được kết quả. Hãy thử lại cùng phiếu để kiểm tra số lượng đã ghi."); }
    } finally { setBusy(false); }
  }

  const locked = busy || uncertain;
  return <SupplyActionDialog title={action.type === "issue" ? "Cấp vật tư cho chuyến" : "Hoàn nhập vật tư"} onClose={onClose} busy={locked}>
    <form method="post" onSubmit={submit} className="space-y-4" aria-busy={busy}>
      <p className="text-sm font-semibold">{departureOptionLabel(departure)}</p>
      <fieldset disabled={locked} className="min-w-0 space-y-4">
        {action.type === "issue" ? <>
          <AssetSelectField id="movement-item" label="Vật tư" value={itemId} required onChange={setItemId} icon={Package}
            disabled={locked || catalog.loading}
            placeholder={catalog.loading ? "Đang tải vật tư…" : items.length ? "Chọn vật tư" : "Chưa có vật tư để chọn"}
            options={items.map(item => ({ value: String(item.item_id), label: item.name,
              detail: `Tồn kho ${item.on_hand} ${item.unit}`, imageUrl: item.image_url }))} />
          {catalog.error && <ErrorState title="Không tải được vật tư" message={catalog.error} onRetry={catalog.reload} />}
          {catalog.data && <Pagination label="Phân trang vật tư cấp" noun="vật tư" {...catalog.data.pagination} onChange={next => { setItemPage(next); setItemId(""); }} disabled={catalog.loading} />}
        </> : <p className="text-sm">{action.item.name} · Có thể hoàn nhập {action.item.remaining} {action.item.unit}</p>}
        <SelectField id="movement-recipient" label={action.type === "issue" ? "Người nhận" : "Người hoàn nhập"} value={recipient} onChange={setRecipient} required
          disabled={assignments.loading || recipients.size === 0} options={[{ value: "", label: assignments.loading ? "Đang tải nhân sự…" : recipients.size ? "Chọn nhân sự" : "Chưa có nhân sự để chọn" },
            ...[...recipients].map(([id, label]) => ({ value: String(id), label }))]} />
        {assignments.error && <ErrorState title="Không tải được phân công" message={assignments.error} onRetry={assignments.reload} />}
        {!assignments.loading && !recipients.size && <p className="text-sm text-[#5C636A]">Gán nhân sự trong mục Vận hành chuyến để tiếp tục.</p>}
        <Input id="movement-quantity" label={`${action.type === "issue" ? "Số lượng cấp cho chuyến" : "Số lượng hoàn nhập"}${chosen ? ` (${chosen.unit})` : ""}`}
          helperText={action.type === "issue" && chosen ? `Đã cấp ròng cho chuyến: ${netIssued} ${chosen.unit}.` : undefined}
          type="number" min={1} max={maximum} required value={quantity} onChange={event => setQuantity(event.target.value)} />
        <TextAreaField id="movement-note" label="Ghi chú" value={note} onChange={setNote} required maxLength={500} />
      </fieldset>
      {error && <p role="alert" className="text-sm text-[#C62828]">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" disabled={locked} onClick={onClose}>Hủy</Button>
        <Button type="submit" variant="brand" isLoading={busy} disabled={!uncertain && (!chosen || !maximum || !recipient)}>{uncertain ? "Thử lại cùng phiếu" : "Lưu phiếu"}</Button>
      </div>
    </form>
  </SupplyActionDialog>;
}
