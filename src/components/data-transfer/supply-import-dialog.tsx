"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { Download, FileUp, Info } from "lucide-react";
import { Dialog, Notice, Spinner, buttonOutline } from "@/components/accounts/ui-parts";
import { SUPPLY_CATEGORY_LABELS } from "@/lib/supply-ui";
import { supplyApi } from "@/lib/staff-ops-client";
import { ImportFileError, checkSupplyRows, downloadTable, readSheet, supplyTemplate, type FileFormat, type SupplyImportCheck } from "@/lib/data-transfer";
import { buttonBlue, linkBlue as link } from "./styles";
export const downloadSupplyTemplate = (format: FileFormat) => downloadTable(supplyTemplate, `mau-nhap-vat-tu.${format}`, format);

export function SupplyImportDialog({ onClose, onDone }: { onClose: () => void; onDone: (message: string) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [check, setCheck] = useState<SupplyImportCheck | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [guide, setGuide] = useState(false);
  const ready = check !== null && check.rows.length > 0 && check.problems.length === 0;

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError("");
    setCheck(null);
    setFileName(file.name);
    try { setCheck(checkSupplyRows(await readSheet(file))); }
    catch (cause) { setError(cause instanceof ImportFileError ? cause.message : "Không đọc được file. Vui lòng thử lại."); }
    finally {
      if (inputRef.current) inputRef.current.value = ""; // the same file can be chosen again after fixing it
      setBusy(false);
    }
  }

  async function template(format: FileFormat) {
    try { await downloadSupplyTemplate(format); } catch { setError("Không tải được file mẫu. Vui lòng thử lại."); }
  }

  async function submit() {
    if (!ready) return;
    setBusy(true);
    setError("");
    try {
      const { created, restored = 0, skipped } = await supplyApi.import(check.rows);
      const names = `${skipped.slice(0, 5).join(", ")}${skipped.length > 5 ? "…" : ""}`;
      const imported = restored ? `Đã nhập ${created + restored} vật tư, trong đó ${restored} vật tư được đưa lại vào danh mục.` : `Đã thêm ${created} vật tư.`;
      onDone(`${imported}${skipped.length ? ` Bỏ qua ${skipped.length} vật tư đã có (${names}).` : ""}`);
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : "Không nhập được dữ liệu. Vui lòng thử lại.");
      setBusy(false);
    }
  }

  return <Dialog title="Nhập danh sách vật tư" labelledBy="import-dialog-title" busy={busy} onClose={onClose} actions={<>
    <button type="button" className={`${link} sm:mr-auto`} aria-expanded={guide} onClick={() => setGuide(!guide)}>
      <Info aria-hidden="true" className="size-4" /> Xem hướng dẫn nhập</button>
    <button type="button" className={buttonOutline} disabled={busy} onClick={onClose}>Hủy</button>
    <button type="button" className={buttonBlue} disabled={busy || !ready} onClick={submit}>{busy && <Spinner />} Nhập dữ liệu</button>
  </>}>
    <div className="rounded-[6px] border border-dashed border-[#B9C7DC] bg-[#F7FAFE] px-4 py-6 text-center">
      <input ref={inputRef} type="file" accept=".xlsx,.csv" className="hidden" aria-label="File danh sách vật tư" onChange={choose} />
      <button type="button" className={buttonOutline} disabled={busy} onClick={() => inputRef.current?.click()}>
        <FileUp aria-hidden="true" className="size-4" /> {fileName ? "Chọn file khác" : "Chọn file"}</button>
      <p className="mt-3 text-xs text-[#5C636A]">File .xlsx hoặc .csv, tối đa 5 MB và 1.000 dòng</p>
      {fileName && <p className="mt-2 text-sm font-semibold wrap-anywhere">{fileName}</p>}
      <div className="mt-2 flex flex-wrap justify-center gap-x-5">
        <button type="button" className={link} onClick={() => template("xlsx")}><Download aria-hidden="true" className="size-4" /> Tải mẫu Excel (.xlsx)</button>
        <button type="button" className={link} onClick={() => template("csv")}><Download aria-hidden="true" className="size-4" /> Tải mẫu CSV (.csv)</button>
      </div>
    </div>
    {guide && <ul className="list-disc space-y-1 pl-5 text-sm">
      <li>Giữ nguyên dòng tiêu đề của file mẫu. Chỉ trang tính đầu tiên được đọc.</li>
      <li>Nhóm là một trong: {Object.values(SUPPLY_CATEGORY_LABELS).join(", ")}.</li>
      <li>Đơn giá (VND, số nguyên), Ngưỡng cảnh báo tồn và Link hình ảnh có thể để trống.</li>
      <li>Link hình ảnh là URL HTTPS trực tiếp tới ảnh công khai trên Supabase Storage hoặc website khác, không phải link trang sản phẩm.</li>
      <li>Vật tư đang có trong danh mục được bỏ qua. Nhập lại vật tư đã xóa sẽ đưa vật tư đó trở lại danh mục và phải giữ nguyên đơn vị tính.</li>
      <li>Vật tư mới có tồn bằng 0. Số lượng nhập kho ghi qua phiếu nhập kho.</li>
    </ul>}
    <div aria-live="polite" className="space-y-3 empty:hidden">
      {ready && <Notice tone="info" title={`Sẵn sàng nhập ${check.rows.length} dòng.`} />}
      {check && check.problems.length > 0 && <Notice tone="danger" title={`Có ${check.problems.length} dòng cần sửa. Chưa có dữ liệu nào được nhập.`}>
        <ul className="max-h-40 space-y-1 overflow-y-auto" tabIndex={0} aria-label="Các dòng cần sửa">
          {check.problems.slice(0, 50).map((problem) => <li key={problem.line}><strong>Dòng {problem.line}:</strong> {problem.message}</li>)}
          {check.problems.length > 50 && <li>Và {check.problems.length - 50} dòng khác.</li>}
        </ul>
      </Notice>}
      {error && <Notice tone="danger" title={error} />}
    </div>
  </Dialog>;
}
