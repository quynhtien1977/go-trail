"use client";

import { useEffect, useEffectEvent, useId, useRef, type ReactNode, type RefObject } from "react";
import { AlertTriangle, ChevronLeft, ChevronRight, Info, Loader2, X, XCircle } from "lucide-react";
import type { Role } from "@/schemas/auth";
import { cn } from "@/lib/utils";
import { PAGE_SIZES, ROLE_LABELS, STATUS_LABELS, formatCount, initials, type AccountStatus, type Tone } from "@/lib/customer-account-ui";

export const toneClass: Record<Tone, string> = {
  success: "bg-[#E8F5E9] text-[#186734]",
  warning: "bg-[#FFF8E1] text-[#8A5A00]",
  neutral: "bg-[#F5F5F5] text-[#616161]",
  danger: "bg-[#FFEBEE] text-[#C62828]",
};

export function Tag({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) {
  return <span className={cn("inline-flex items-center whitespace-nowrap rounded-[5px] px-2 py-0.5 text-xs font-semibold", toneClass[tone], className)}>{children}</span>;
}

export function StatusTag({ status }: { status: AccountStatus }) {
  return <Tag tone={status === "Active" ? "success" : "danger"}>{STATUS_LABELS[status]}</Tag>;
}

const roleClass: Record<Role, string> = {
  Customer: "bg-[#F3F6FB] text-[#3D4E66]",
  Leader: "bg-[#E8F5E9] text-[#186734]",
  RouteMgr: "bg-[#FFF8E1] text-[#8A5A00]",
  HRMgr: "border border-[#B8C7DC] bg-[#F3F6FB] text-[#263449]",
  Admin: "bg-[#263449] text-white",
};
export function RoleTag({ role }: { role: Role }) {
  return <span className={cn("inline-flex whitespace-nowrap rounded-[5px] px-2 py-0.5 text-xs font-semibold", roleClass[role])}>{ROLE_LABELS[role]}</span>;
}

export function Avatar({ name, size = "md" }: { name: string; size?: "md" | "lg" }) {
  return (
    <span aria-hidden="true" className={cn("flex shrink-0 items-center justify-center rounded-[6px] bg-[#E8EEF8] font-bold text-[#2458A6]",
      size === "lg" ? "size-10 text-sm" : "size-8 text-xs")}>{initials(name)}</span>
  );
}

export function Notice({ tone, title, children, action }: { tone: "danger" | "warning" | "info"; title: string; children?: ReactNode; action?: ReactNode }) {
  const Icon = tone === "danger" ? XCircle : tone === "warning" ? AlertTriangle : Info;
  const palette = tone === "danger" ? "border-[#C62828]/30 bg-[#FFEBEE] text-[#C62828]"
    : tone === "warning" ? "border-[#8A5A00]/30 bg-[#FFF8E1] text-[#8A5A00]" : "border-[#D8E2EF] bg-[#E8EEF8]/60 text-[#263449]";
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={cn("flex gap-3 rounded-[8px] border p-3.5", palette)}>
      <Icon aria-hidden="true" className={cn("mt-0.5 size-5 shrink-0", tone === "info" && "text-[#2458A6]")} />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-bold">{title}</p>
        {children && <div className="mt-1 text-[#263449]">{children}</div>}
        {action && <div className="mt-3">{action}</div>}
      </div>
    </div>
  );
}

export const buttonBase = "inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-[6px] px-4 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2458A6] disabled:cursor-not-allowed disabled:opacity-60";
export const buttonOutline = cn(buttonBase, "border border-[#D8E2EF] bg-white text-[#263449] hover:bg-[#E8EEF8]");
export const buttonOutlineDanger = cn(buttonBase, "border border-[#C62828]/40 bg-white text-[#C62828] hover:bg-[#FFEBEE]");
export const buttonOutlineGreen = cn(buttonBase, "border border-[#186734]/40 bg-white text-[#186734] hover:bg-[#E8F5E9]");
export const buttonYellow = cn(buttonBase, "bg-[#FEBB02] font-bold text-black hover:bg-[#E5A800]");
export const buttonDanger = cn(buttonBase, "bg-[#C62828] font-bold text-white hover:bg-[#A61F1F]");
export const buttonGreen = cn(buttonBase, "bg-[#186734] font-bold text-white hover:bg-[#125228]");
export const smallButton = "min-h-9 px-3 text-xs";

export function StatTile({ label, value, tone, loading, hint }: { label: string; value: number | string | null; tone?: "success" | "danger"; loading: boolean; hint?: string }) {
  return (
    <div className="min-w-0 rounded-[8px] border border-[#D8E2EF] bg-white p-4">
      <p className="text-sm font-medium text-[#3D4E66]">{label}</p>
      <p className={cn("mt-1 text-2xl font-bold tabular-nums", tone === "success" ? "text-[#186734]" : tone === "danger" ? "text-[#C62828]" : "text-[#263449]")}>
        {value !== null ? (typeof value === "number" ? formatCount(value) : value) : loading
          ? <span aria-label="Đang tải" className="inline-block h-7 w-16 animate-pulse rounded-[5px] bg-[#E8EEF8]" />
          : <span aria-label="Không có dữ liệu">—</span>}
      </p>
      {hint && <p className="mt-2 text-xs text-[#3D4E66]">{hint}</p>}
    </div>
  );
}

export function Pagination({ page, totalPages, totalItems, pageSize, noun, onPage, onPageSize }: {
  page: number; totalPages: number; totalItems: number; pageSize: number; noun: string;
  onPage: (page: number) => void; onPageSize: (size: number) => void;
}) {
  const from = totalItems === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, totalItems);
  return (
    <div className="flex flex-col gap-3 border-t border-[#D8E2EF] px-4 py-3 text-sm text-[#3D4E66] sm:flex-row sm:items-center sm:justify-between">
      <p>Hiển thị <span className="font-semibold text-[#263449]">{from}–{to}</span> / {formatCount(totalItems)} {noun}</p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2">
          <span>Số dòng:</span>
          <select value={pageSize} onChange={(event) => onPageSize(Number(event.target.value))}
            className="h-9 rounded-[6px] border border-[#D8E2EF] bg-white px-2 text-[#263449] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2458A6]">
            {PAGE_SIZES.map((size) => <option key={size} value={size}>{size} / trang</option>)}
          </select>
        </label>
        <button type="button" onClick={() => onPage(page - 1)} disabled={page <= 1} aria-label="Trang trước" className={cn(buttonOutline, "min-h-9 px-2")}>
          <ChevronLeft aria-hidden="true" className="size-4" /> Trước
        </button>
        <span className="min-w-16 text-center text-[#263449]">Trang {page} / {Math.max(1, totalPages)}</span>
        <button type="button" onClick={() => onPage(page + 1)} disabled={page >= totalPages} aria-label="Trang sau" className={cn(buttonOutline, "min-h-9 px-2")}>
          Sau <ChevronRight aria-hidden="true" className="size-4" />
        </button>
      </div>
    </div>
  );
}

// Locks page scroll while an overlay is open. The removed scrollbar's width is added back as padding,
// so the page behind the overlay does not shift sideways when it opens or closes.
const overlayStack: symbol[] = [];
let originalBodyStyle: { overflow: string; paddingRight: string } | null = null;
function useOverlay(panelRef: RefObject<HTMLDivElement | null>, onClose: () => void, locked: boolean) {
  const close = useEffectEvent(() => { if (!locked) onClose(); });
  useEffect(() => {
    const id = Symbol("overlay");
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const body = document.body;
    if (overlayStack.length === 0) {
      originalBodyStyle = { overflow: body.style.overflow, paddingRight: body.style.paddingRight };
      const scrollbar = window.innerWidth - document.documentElement.clientWidth;
      if (scrollbar > 0) body.style.paddingRight = `${(parseFloat(getComputedStyle(body).paddingRight) || 0) + scrollbar}px`;
      body.style.overflow = "hidden";
    }
    overlayStack.push(id);
    const onKey = (event: KeyboardEvent) => {
      if (overlayStack.at(-1) !== id) return;
      if (event.key === "Escape") {
        // Let the expanded picker handle Escape even when its popup has focus.
        if (panelRef.current?.querySelector('[role="combobox"][aria-haspopup="listbox"][aria-expanded="true"]')) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        close();
        return;
      }
      const panel = panelRef.current;
      if (event.key !== "Tab" || !panel) return;
      const focusable = Array.from(panel.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )).filter((element) => element.getClientRects().length > 0 && !element.closest('[aria-hidden="true"]'));
      if (focusable.length === 0) {
        event.preventDefault();
        panel.focus();
      } else if (!panel.contains(document.activeElement) || (event.shiftKey && document.activeElement === focusable[0])
        || (!event.shiftKey && document.activeElement === focusable[focusable.length - 1])) {
        event.preventDefault();
        (event.shiftKey ? focusable[focusable.length - 1] : focusable[0]).focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      const index = overlayStack.indexOf(id);
      if (index !== -1) overlayStack.splice(index, 1);
      if (overlayStack.length === 0 && originalBodyStyle) {
        body.style.overflow = originalBodyStyle.overflow;
        body.style.paddingRight = originalBodyStyle.paddingRight;
        originalBodyStyle = null;
      }
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [panelRef]);
}

export function Drawer({ title, onClose, children, footer, labelledBy, description, busy = false }: {
  title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode;
  labelledBy?: string; description?: string; busy?: boolean;
}) {
  const id = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useOverlay(panelRef, onClose, busy);
  useEffect(() => { closeRef.current?.focus(); }, []);
  return (
    <div className="fixed inset-0 z-[100000] flex justify-end bg-black/50 duration-200 animate-in fade-in motion-reduce:animate-none print:contents"
      onClick={event => { if (!busy && event.target === event.currentTarget) onClose(); }}>
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={labelledBy ?? id}
        aria-describedby={description ? `${id}-description` : undefined} tabIndex={-1}
        className="flex h-dvh w-full max-w-2xl flex-col border-l border-[#D8E2EF] bg-white duration-200 ease-out animate-in slide-in-from-right motion-reduce:animate-none print:h-auto print:max-w-none print:border-0">
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[#D8E2EF] bg-[#E8EEF8]/65 p-4 text-[#263449] sm:px-5">
          <div className="min-w-0 flex-1 self-center">
            {typeof title === "string" ? <h2 id={id} className="text-lg font-bold wrap-anywhere text-[#263449]">{title}</h2> : <div id={labelledBy ? undefined : id}>{title}</div>}
            {description && <p id={`${id}-description`} className="mt-1 text-sm text-[#3D4E66]">{description}</p>}
          </div>
          <button ref={closeRef} type="button" onClick={onClose} disabled={busy} aria-label="Đóng" className="flex size-11 shrink-0 items-center justify-center rounded-[6px] border border-[#D8E2EF] bg-white text-[#3D4E66] transition-colors hover:bg-[#E8EEF8] hover:text-[#263449] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2458A6] print:hidden">
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-4 sm:p-5 print:overflow-visible">{children}</div>
        {footer && <div className="shrink-0 border-t border-[#D8E2EF] bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] print:hidden">{footer}</div>}
      </div>
    </div>
  );
}

export function Dialog({ title, onClose, children, actions, busy, labelledBy }: {
  title: ReactNode; onClose: () => void; children: ReactNode; actions: ReactNode; busy: boolean; labelledBy: string;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  useOverlay(panelRef, onClose, busy);
  useEffect(() => { panelRef.current?.querySelector<HTMLElement>("button, input")?.focus(); }, []);
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 duration-150 animate-in fade-in motion-reduce:animate-none sm:items-center sm:p-4"
      onClick={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={labelledBy} tabIndex={-1}
        className="max-h-[90dvh] w-full overflow-y-auto rounded-t-[8px] border border-[#D8E2EF] bg-white text-[#263449] duration-200 ease-out animate-in slide-in-from-bottom motion-reduce:animate-none sm:max-w-[480px] sm:rounded-[8px] sm:slide-in-from-bottom-0 sm:zoom-in-95">
        <div className="flex items-center justify-between gap-2 border-b border-[#D8E2EF] bg-[#E8EEF8]/50 px-5 py-3 text-[#263449]">
          <h2 id={labelledBy} className="flex items-center gap-2 text-lg font-bold">{title}</h2>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Đóng" className="flex size-11 items-center justify-center rounded-[6px] text-[#3D4E66] transition-colors hover:bg-[#E8EEF8] hover:text-[#263449] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2458A6]">
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>
        <div className="space-y-4 p-5">{children}</div>
        <div className="flex flex-col-reverse gap-2 border-t border-[#D8E2EF] p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:flex-row sm:justify-end">{actions}</div>
      </div>
    </div>
  );
}

export function Spinner() { return <Loader2 aria-hidden="true" className="size-4 animate-spin" />; }

export function SkeletonRows({ rows = 5 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Đang tải" className="divide-y divide-[#E8EEF8]">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex items-center gap-3 px-4 py-4">
          <span className="size-8 animate-pulse rounded-[6px] bg-[#E8EEF8]" />
          <span className="h-4 flex-1 animate-pulse rounded-[5px] bg-[#E8EEF8]" />
          <span className="hidden h-4 w-24 animate-pulse rounded-[5px] bg-[#E8EEF8] sm:block" />
        </div>
      ))}
    </div>
  );
}

export function EmptyBlock({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="px-4 py-12 text-center">
      <div className="mx-auto flex size-12 items-center justify-center text-[#3D4E66]">{icon}</div>
      <p className="mt-3 font-bold text-[#263449]">{title}</p>
      {children && <p className="mx-auto mt-1 max-w-sm text-sm text-[#3D4E66]">{children}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}
