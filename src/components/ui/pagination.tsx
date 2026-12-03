"use client";

import { ChevronLeft, ChevronRight, LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";

const formatCount = new Intl.NumberFormat("vi-VN");
const control = "inline-flex min-h-10 items-center justify-center gap-1 rounded-[6px] border px-2.5 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50";

type PaginationProps = {
  page: number;
  totalItems?: number;
  pageSize?: number;
  noun?: string;
  label?: string;
  onChange: (page: number) => void;
  pageSizes?: readonly number[];
  onPageSize?: (pageSize: number) => void;
  disabled?: boolean;
  dark?: boolean;
} & ({ totalPages: number; hasMore?: never } | { totalPages?: never; hasMore: boolean });

export function Pagination({ page, totalPages, hasMore, totalItems, pageSize, noun = "mục",
  label = "Phân trang", onChange, pageSizes, onPageSize, disabled, dark }: PaginationProps) {
  const canAdvance = totalPages === undefined ? hasMore : page < totalPages;
  if (page <= 1 && !canAdvance && !onPageSize) return null;

  const count = totalItems === undefined ? null : `${formatCount.format(totalItems)} ${noun}`;
  const first = pageSize ? (page - 1) * pageSize + 1 : 0;
  const range = pageSize && totalItems !== undefined && first <= totalItems
    ? `${formatCount.format(first)}–${formatCount.format(Math.min(page * pageSize, totalItems))} / ` : "";
  const button = cn(control, dark
    ? "border-white/25 text-[#FEBB02] hover:bg-white/10 focus-visible:outline-[#FEBB02]"
    : "border-[#D8E2EF] bg-white text-[#263449] hover:bg-[#E8EEF8] focus-visible:outline-[#2458A6]");

  return (
    <nav aria-label={label} className={cn("flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t text-sm print:hidden",
      dark ? "border-white/20 pt-3 text-neutral-200" : "border-[#D8E2EF] px-3 py-3 text-[#3D4E66] sm:px-4")}>
      {count && <p className="tabular-nums" aria-live="polite">{range}{count}</p>}
      <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
        {onPageSize && pageSizes && <label className="flex items-center gap-1.5">
          <span>Số dòng</span>
          <select value={pageSize} onChange={event => onPageSize(Number(event.target.value))} disabled={disabled}
            className={cn(button, "px-2 font-normal")}>
            {pageSizes.map(size => <option key={size} value={size}>{size} / trang</option>)}
          </select>
        </label>}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button type="button" className={button} aria-label="Trang trước" disabled={disabled || page <= 1} onClick={() => onChange(page - 1)}>
            <ChevronLeft aria-hidden="true" className="size-4" /> Trước
          </button>
          <span className="whitespace-nowrap text-center tabular-nums" aria-live="polite">
            Trang {page}{totalPages !== undefined && ` / ${Math.max(1, totalPages)}`}
          </span>
          <button type="button" className={button} aria-label="Trang sau" disabled={disabled || !canAdvance} onClick={() => onChange(page + 1)}>
            Sau <ChevronRight aria-hidden="true" className="size-4" />
          </button>
        </div>
      </div>
    </nav>
  );
}

export function LoadMoreButton({ label, pendingLabel, pending, onClick }: {
  label: string; pendingLabel: string; pending: boolean; onClick: () => void;
}) {
  return (
    <div className="pt-2 text-center">
      <button type="button" onClick={onClick} disabled={pending} aria-busy={pending}
        className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-[6px] bg-neutral-100 px-4 text-xs font-bold text-neutral-800 transition-colors hover:bg-neutral-200 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-wait">
        {pending && <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />}
        {pending ? pendingLabel : label}
      </button>
    </div>
  );
}
