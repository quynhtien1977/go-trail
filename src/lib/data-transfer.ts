// Spreadsheet import/export for the back office: CSV, template and row checks (pure, unit-tested) plus file download.
// The Excel libraries load on demand, so the list pages stay light.
import { importFileLimit, importRowLimit } from "@/schemas/data-transfer";
import { storageImageUrl } from "@/schemas/storage-image";
import { supplyImportRowSchema, supplyNameKey, type SupplyCategory, type SupplyImportRow, type SupplyItemDto } from "@/schemas/inventory";
import { SUPPLY_CATEGORY_LABELS } from "./supply-ui";

export type FileFormat = "xlsx" | "csv";
export type CellValue = string | number | null;
export type Column<T> = { header: string; width: number; value: (row: T) => CellValue };
export type SheetTable = { headers: string[]; widths: number[]; rows: CellValue[][] };

// ---------- CSV ----------

// A cell that starts like a formula would run when the file is opened; a leading apostrophe keeps it as text.
const formulaStart = /^(?:[\t\r\n]|\s*[=+\-@])/;
function csvCell(value: CellValue): string {
  if (value === null) return "";
  if (typeof value === "number") return String(value);
  const text = formulaStart.test(value) ? `'${value}` : value;
  return /[",;\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

// The byte-order mark makes Excel read Vietnamese text as UTF-8.
export function toCsv(table: Pick<SheetTable, "headers" | "rows">): string {
  return "﻿" + [table.headers, ...table.rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

// Excel in Vietnamese locales saves CSV with semicolons, so the separator is taken from the header line.
export class ImportFileError extends Error {}

export function parseCsv(input: string): string[][] {
  const text = input.replace(/^﻿/, "");
  const header = text.split(/\r?\n/, 1)[0];
  const separator = [",", ";", "\t"].reduce((best, next) => header.split(next).length > header.split(best).length ? next : best);
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false, closedQuote = false;
  const badRecord = (hint = "Kiểm tra lại dấu ngoặc kép.") =>
    new ImportFileError(`File CSV sai định dạng ở dòng ${rows.length + 1}. ${hint}`);
  function appendRow() {
    row.push(cell);
    if (rows.length && row.length > rows[0].length) {
      throw badRecord("Có nhiều cột hơn dòng tiêu đề. Kiểm tra dấu phân cách và dấu ngoặc kép.");
    }
    rows.push(row);
    row = [];
    cell = "";
    closedQuote = false;
  }
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[index + 1] === '"') { cell += '"'; index++; }
      else { quoted = false; closedQuote = true; }
    } else if (char === separator) {
      row.push(cell); cell = ""; closedQuote = false;
    }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index++;
      appendRow();
    } else if (closedQuote || (char === '"' && cell !== "")) throw badRecord();
    else if (char === '"') quoted = true;
    else cell += char;
  }
  if (quoted) throw badRecord();
  if (cell !== "" || closedQuote || row.length) appendRow();
  return rows;
}

// ---------- Exported columns ----------

const timeZone = "Asia/Ho_Chi_Minh";
function day(iso: string | null): string | null {
  return iso ? new Intl.DateTimeFormat("vi-VN", { timeZone, day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso)) : null;
}

export const supplyColumns: Column<SupplyItemDto>[] = [
  { header: "Mã", width: 8, value: (item) => item.item_id },
  { header: "Tên vật tư", width: 32, value: (item) => item.name },
  { header: "Nhóm", width: 16, value: (item) => SUPPLY_CATEGORY_LABELS[item.category] },
  { header: "Đơn vị tính", width: 16, value: (item) => item.unit },
  { header: "Đơn giá (VND)", width: 16, value: (item) => item.unit_price === null ? null : Number(item.unit_price) },
  { header: "Tồn hiện tại", width: 14, value: (item) => item.on_hand },
  { header: "Ngưỡng cảnh báo tồn", width: 22, value: (item) => item.low_stock_threshold },
  { header: "Trạng thái", width: 16, value: (item) => item.is_active ? "Đang dùng" : "Ngừng sử dụng" },
  { header: "Ngày tạo", width: 14, value: (item) => day(item.created_at) },
  { header: "Link hình ảnh", width: 60, value: (item) => item.image_url },
];

export function toTable<T>(columns: Column<T>[], rows: T[]): SheetTable {
  return { headers: columns.map((column) => column.header), widths: columns.map((column) => column.width),
    rows: rows.map((row) => columns.map((column) => column.value(row))) };
}

export function exportFileName(prefix: string, format: FileFormat, now = new Date()): string {
  return `${prefix}-${new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now)}.${format}`;
}

// ---------- Supply import ----------

export const supplyTemplate: SheetTable = {
  headers: ["Tên vật tư", "Nhóm", "Đơn vị tính", "Đơn giá (VND)", "Ngưỡng cảnh báo tồn", "Link hình ảnh"],
  widths: [32, 16, 16, 16, 22, 60],
  rows: [["Nước suối", "Nước uống", "chai 500ml", 5000, 50, null], ["Lương khô", "Đồ ăn", "gói 100g", 15000, 20, null],
    ["Băng gạc y tế", "Y tế", "hộp", null, null, null]],
};
const validImage = storageImageUrl("supplies");

export type ImportProblem = { line: number; message: string };
export type SupplyImportCheck = { rows: SupplyImportRow[]; problems: ImportProblem[] };

const plain = (value: unknown) => String(value ?? "").normalize("NFC").replace(/^'(?=\s*[=+\-@])/, "").replace(/\s+/g, " ").trim();
const fold = (value: unknown) => plain(value).toLowerCase();
const categories = new Map<string, SupplyCategory>(Object.entries(SUPPLY_CATEGORY_LABELS).flatMap(([key, label]) =>
  [[fold(label), key as SupplyCategory], [fold(key), key as SupplyCategory]]));

// Columns are found by header, so an exported list can be imported back; stock and status columns are ignored.
export function checkSupplyRows(sheet: readonly (readonly unknown[])[]): SupplyImportCheck {
  const headers = (sheet[0] ?? []).map(fold);
  const [nameAt, categoryAt, unitAt, priceAt, thresholdAt, imageAt] = supplyTemplate.headers.map((header) => headers.indexOf(fold(header)));
  const missing = supplyTemplate.headers.slice(0, 3).filter((_, index) => [nameAt, categoryAt, unitAt][index] < 0);
  if (missing.length) return { rows: [], problems: [{ line: 1, message: `Thiếu cột ${missing.join(", ")}. Hãy dùng file mẫu.` }] };

  const rows: SupplyImportRow[] = [], problems: ImportProblem[] = [], seen = new Map<string, number>();
  let filled = 0;
  for (const [index, cells] of sheet.slice(1).entries()) {
    if (cells.every((cell) => plain(cell) === "")) continue;
    const line = index + 2, issues: string[] = [];
    if (++filled > importRowLimit) return { rows: [], problems: [{ line, message: "File có hơn 1.000 dòng. Hãy tách thành nhiều file." }] };
    const name = plain(cells[nameAt]), unit = plain(cells[unitAt]);
    const category = categories.get(fold(cells[categoryAt]));
    const threshold = thresholdAt < 0 ? "" : plain(cells[thresholdAt]);
    const image = imageAt < 0 ? "" : plain(cells[imageAt]);
    // "15.000" and "15,000" are thousands separators in VND, never decimals.
    // Excel number cells arrive as numbers: those must already be whole, not stripped of a decimal point.
    const priceCell = priceAt < 0 ? null : cells[priceAt];
    const textPrice = typeof priceCell === "number" ? (Number.isSafeInteger(priceCell) ? String(priceCell) : "x") : plain(priceCell);
    const price = /^[1-9]\d{0,2}([., ])\d{3}(?:\1\d{3})*$/.test(textPrice) ? textPrice.replace(/[., ]/g, "") : textPrice;
    if (!name || name.length > 100) issues.push("Tên vật tư phải có từ 1 đến 100 ký tự");
    if (!category) issues.push(`Nhóm phải là ${Object.values(SUPPLY_CATEGORY_LABELS).join(", ")}`);
    if (!unit || unit.length > 50) issues.push("Đơn vị tính phải có từ 1 đến 50 ký tự");
    if (price && !/^(0|[1-9]\d{0,13})$/.test(price)) issues.push("Đơn giá phải là số tiền VND nguyên, không âm");
    if (threshold && (!/^\d+$/.test(threshold) || Number(threshold) > 2147483647)) issues.push("Ngưỡng cảnh báo tồn phải là số nguyên không âm");
    if (image && !validImage.safeParse(image).success) {
      issues.push("Link hình ảnh phải là ảnh .webp, .jpg hoặc .png trong thư mục supplies của Supabase Storage dự án");
    }
    const key = supplyNameKey(name), first = seen.get(key);
    if (name && first !== undefined) issues.push(`Trùng tên với dòng ${first}`);
    else if (name) seen.set(key, line);
    const parsed = issues.length ? null : supplyImportRowSchema.safeParse({ name, category, unit, unit_price: price || null,
      low_stock_threshold: threshold ? Number(threshold) : null, image_url: image || null });
    if (parsed?.success) rows.push(parsed.data);
    else problems.push({ line, message: `${issues.join("; ") || "Có ký tự không hợp lệ"}.` });
  }
  if (!filled) problems.push({ line: 1, message: "File chưa có dòng vật tư nào." });
  return { rows, problems };
}

// ---------- Files (browser) ----------

export async function readSheet(file: File): Promise<unknown[][]> {
  if (file.size > importFileLimit) throw new ImportFileError("File lớn hơn 5 MB.");
  const name = file.name.toLowerCase();
  if (name.endsWith(".csv")) {
    let csv: string;
    try { csv = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()); }
    catch { throw new ImportFileError("File CSV phải lưu theo mã UTF-8. Trong Excel, chọn kiểu “CSV UTF-8”."); }
    return parseCsv(csv);
  }
  if (!name.endsWith(".xlsx")) throw new ImportFileError("Chỉ nhận file .xlsx hoặc .csv.");
  try {
    const { readSheet: readWorksheet } = await import("read-excel-file/browser");
    return await readWorksheet(file);
  } catch { throw new ImportFileError("Không đọc được file Excel. Hãy kiểm tra lại file."); }
}

export async function downloadTable(table: SheetTable, fileName: string, format: FileFormat): Promise<void> {
  let blob: Blob;
  if (format === "csv") blob = new Blob([toCsv(table)], { type: "text/csv;charset=utf-8" });
  else {
    const { default: writeXlsxFile } = await import("write-excel-file/browser");
    // Text cells are typed as strings, so Excel never evaluates them.
    blob = await writeXlsxFile([
      table.headers.map((value) => ({ value, type: String, fontWeight: "bold" as const })),
      ...table.rows.map((row) => row.map((value) => value === null ? null
        : typeof value === "number" ? { value, type: Number } : { value, type: String })),
    ], { columns: table.widths.map((width) => ({ width })), stickyRowsCount: 1 }).toBlob();
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
