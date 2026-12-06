"use client";

import { useEffect, useEffectEvent, useRef, useState, type ReactNode, type RefObject } from "react";
import { ArrowLeft, X } from "lucide-react";
import { cn } from "@/lib/utils";

const focusBlue =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2458A6]";
export const alignedPaneHeaderClass = "xl:min-h-18";
export const alignedColumnHeaderClass = "xl:h-14 min-[1600px]:h-10";

export function useMasterColumnWidths<T extends string>(defaults: Record<T, number>) {
  const [widths, setWidths] = useState(defaults);
  const addedWidth = (Object.keys(defaults) as T[]).reduce(
    (total, key) => total + Math.max(0, widths[key] - defaults[key]), 0,
  );
  return {
    widths,
    addedWidth,
    handle: (key: T, label: string) => (
      <ColumnResizeHandle label={label} width={widths[key]} minimum={defaults[key]}
        onResize={width => setWidths(current => ({ ...current, [key]: width }))} />
    ),
  };
}

function ColumnResizeHandle({ label, width, minimum, onResize }: {
  label: string;
  width: number;
  minimum: number;
  onResize: (width: number) => void;
}) {
  const drag = useRef<{ x: number; width: number } | null>(null);
  const maximum = minimum + 240;
  function resize(next: number) {
    onResize(Math.min(maximum, Math.max(minimum, Math.round(next))));
  }
  return (
    <span
      role="separator"
      aria-label={`Độ rộng cột ${label}`}
      aria-orientation="vertical"
      aria-valuemin={minimum}
      aria-valuemax={maximum}
      aria-valuenow={width}
      tabIndex={0}
      title={`Kéo để đổi độ rộng cột ${label}`}
      className={cn("absolute inset-y-0 right-0 hidden w-3 cursor-col-resize touch-none select-none items-center justify-center text-white hover:bg-white/15 focus-visible:bg-white/15 md:flex", focusBlue)}
      onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.focus({ preventScroll: true });
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { x: event.clientX, width };
      }}
      onPointerMove={event => {
        if (drag.current && event.currentTarget.hasPointerCapture(event.pointerId)) {
          resize(drag.current.width + event.clientX - drag.current.x);
        }
      }}
      onLostPointerCapture={() => { drag.current = null; }}
      onKeyDown={event => {
        const step = event.shiftKey ? 32 : 12;
        const sizes: Record<string, number> = { ArrowLeft: width - step, ArrowRight: width + step, Home: minimum, End: maximum };
        const next = sizes[event.key];
        if (typeof next !== "number") return;
        event.preventDefault();
        resize(next);
      }}
    >
      <span aria-hidden="true" className="h-4 w-px bg-white/45" />
    </span>
  );
}

export function MasterDetailSplit({
  children,
  detail,
  toolbar,
  onClose,
  closeDisabled = false,
}: {
  children: ReactNode;
  detail: ReactNode;
  toolbar?: ReactNode;
  onClose?: () => void;
  closeDisabled?: boolean;
}) {
  const isOpen = Boolean(detail);
  const handleClose = useEffectEvent(() => {
    onClose?.();
  });

  useEffect(() => {
    if (!isOpen || !onClose || closeDisabled) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (document.querySelector('[role="combobox"][aria-expanded="true"]')) return;
      event.preventDefault();
      handleClose();
    }

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose, closeDisabled]);

  return (
    <div className="min-w-0 space-y-4 print:space-y-0">
      {toolbar && <div className={cn("min-w-0 space-y-4 print:hidden", isOpen && "hidden xl:block")}>{toolbar}</div>}
      <div className={cn("min-w-0", isOpen && "xl:grid xl:grid-cols-2 xl:items-start xl:gap-4 print:block")}>
        <div className={cn("min-w-0 space-y-4", isOpen && "hidden print:hidden xl:block")}>
          {children}
        </div>
        {detail}
      </div>
    </div>
  );
}

export function DetailPaneShell({
  headingId,
  headingRef,
  headerRef,
  title,
  subtitle,
  statusBadge,
  actions,
  headerFooter,
  onClose,
  closeDisabled = false,
  leadingContent,
  children,
  ariaLabel,
  className,
  headerClassName,
}: {
  headingId: string;
  headingRef?: RefObject<HTMLHeadingElement | null>;
  headerRef?: RefObject<HTMLElement | null>;
  title: ReactNode;
  subtitle?: ReactNode;
  statusBadge?: ReactNode;
  actions?: ReactNode;
  headerFooter?: ReactNode;
  onClose: () => void;
  closeDisabled?: boolean;
  leadingContent?: ReactNode;
  children: ReactNode;
  ariaLabel?: string;
  className?: string;
  headerClassName?: string;
}) {
  return (
    <aside
      aria-label={ariaLabel}
      aria-labelledby={ariaLabel ? undefined : headingId}
      className={cn(
        "min-w-0 rounded-[8px] border border-[#D8E2EF] bg-white print:border-0",
        className,
      )}
    >
      <header ref={headerRef} className={cn("z-10 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-t-[8px] border-b border-[#D8E2EF] bg-[#E8EEF8] px-3 py-3 sm:px-4 xl:sticky xl:top-0 print:static print:bg-white", headerClassName)}>
        <button
          type="button"
          onClick={onClose}
          disabled={closeDisabled}
          className={cn(
            "inline-flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-[5px] text-left text-sm font-semibold text-[#2458A6] hover:text-[#1A4280] disabled:cursor-not-allowed disabled:opacity-50 xl:hidden print:hidden",
            focusBlue,
          )}
        >
          <ArrowLeft aria-hidden="true" className="size-4" /> Về danh sách
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2
              ref={headingRef}
              tabIndex={-1}
              id={headingId}
              className={cn(
                "scroll-mt-20 text-lg font-bold tracking-tight text-[#1A4280]",
                focusBlue,
              )}
            >
              {title}
            </h2>
            {statusBadge}
          </div>
          {subtitle && (
            <div className="mt-0.5 text-xs text-[#3D4E66]">{subtitle}</div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2 print:hidden">
          {actions}
          <button
            type="button"
            onClick={onClose}
            disabled={closeDisabled}
            aria-label="Đóng chi tiết"
            className={cn(
              "hidden size-10 cursor-pointer items-center justify-center rounded-[6px] text-[#3D4E66] transition-colors hover:bg-white/80 hover:text-[#263449] disabled:cursor-not-allowed disabled:opacity-50 xl:inline-flex",
              focusBlue,
            )}
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>
        {headerFooter && <div className="w-full basis-full print:hidden">{headerFooter}</div>}
      </header>
      {leadingContent}
      {children && <div className="space-y-5 px-3 py-4 sm:px-4">{children}</div>}
    </aside>
  );
}
