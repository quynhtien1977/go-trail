"use client";

import { useState } from "react";
import { Info } from "lucide-react";
import { Dialog, Notice, Spinner, buttonOutline } from "@/components/accounts/ui-parts";
import { cn } from "@/lib/utils";
import { downloadTable, exportFileName, type FileFormat, type SheetTable } from "@/lib/data-transfer";
import { buttonBlue } from "./styles";

export type ExportScope = "all" | "filter" | "selected";

export function ExportDialog({ title, noun, filePrefix, selectedCount, hasFilter, load, onClose, onDone }: {
  title: string; noun: string; filePrefix: string; selectedCount: number; hasFilter: boolean;
  load: (scope: ExportScope) => Promise<SheetTable>; onClose: () => void; onDone: (message: string) => void;
}) {
  const [scope, setScope] = useState<ExportScope>("all");
  const [format, setFormat] = useState<FileFormat>("xlsx");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const selectedLabel = `${noun[0].toUpperCase()}${noun.slice(1)} được chọn`;
  const scopes: { value: ExportScope; label: string; disabled?: boolean; hint?: string }[] = [
    { value: "all", label: `Tất cả ${noun}` },
    { value: "filter", label: "Theo bộ lọc hiện tại", disabled: !hasFilter, hint: "Chọn bộ lọc trong danh sách trước." },
    { value: "selected", label: selectedCount ? `${selectedLabel} (${selectedCount})` : selectedLabel,
      disabled: !selectedCount, hint: "Đánh dấu các dòng cần xuất trong danh sách." },
  ];

  async function submit() {
    setBusy(true);
    setError("");
    try {
      const table = await load(scope);
      if (!table.rows.length) { setError("Không có dữ liệu để xuất."); return; }
      await downloadTable(table, exportFileName(filePrefix, format), format);
      onDone(`Đã xuất ${table.rows.length} ${noun}.`);
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : "Không xuất được dữ liệu. Vui lòng thử lại.");
    } finally { setBusy(false); }
  }

  return <Dialog title={title} labelledBy="export-dialog-title" busy={busy} onClose={onClose} actions={<>
    <button type="button" className={buttonOutline} disabled={busy} onClick={onClose}>Hủy</button>
    <button type="button" className={buttonBlue} disabled={busy} onClick={submit}>{busy && <Spinner />} Xuất dữ liệu</button>
  </>}>
    <fieldset disabled={busy}>
      <legend className="text-sm font-bold text-[#263449]">Dữ liệu xuất</legend>
      {scopes.map((item) => <Choice key={item.value} name="export-scope" checked={scope === item.value} onSelect={() => setScope(item.value)}
        label={item.label} disabled={item.disabled} hint={item.disabled ? item.hint : undefined} />)}
    </fieldset>
    <fieldset disabled={busy}>
      <legend className="text-sm font-bold text-[#263449]">Dạng file sẽ xuất</legend>
      <Choice name="export-format" checked={format === "xlsx"} onSelect={() => setFormat("xlsx")} label="File Excel (.xlsx)" />
      <Choice name="export-format" checked={format === "csv"} onSelect={() => setFormat("csv")} label="File CSV (.csv)" />
    </fieldset>
    {error && <Notice tone="danger" title={error} />}
  </Dialog>;
}

function Choice({ name, label, checked, onSelect, disabled, hint }: {
  name: string; label: string; checked: boolean; onSelect: () => void; disabled?: boolean; hint?: string;
}) {
  return <label title={hint} className={cn("flex min-h-10 items-center gap-2.5 text-sm",
    disabled ? "cursor-not-allowed text-[#5C636A]" : "cursor-pointer text-[#263449]")}>
    <input type="radio" name={name} checked={checked} disabled={disabled} onChange={onSelect} className="size-4 accent-[#2458A6]" />
    <span>{label}</span>
    {hint && <><Info aria-hidden="true" className="size-4" /><span className="sr-only">{hint}</span></>}
  </label>;
}
