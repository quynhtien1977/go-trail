"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { ArrowLeft, Boxes, Footprints, QrCode, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";

// Leader shell (DESIGN.md 8.4): mobile-first, black top bar, fixed 3-tab bottom navigation.
// Content widens on tablet/desktop but stays a single readable column for outdoor use.
export const leaderContainer = "mx-auto w-full max-w-[600px] px-4 md:max-w-3xl md:px-6 lg:max-w-6xl";

type TopBar =
  | { kind: "brand" }
  | { kind: "detail"; title: string; subtitle?: string; backHref: string; backLabel?: string; aside?: ReactNode };

export function LeaderShell({ topBar, departureId, children, footer }: {
  topBar: TopBar;
  departureId?: number;
  children: ReactNode;
  // Sticky action area kept above the bottom navigation (e.g. the manifest CTAs).
  footer?: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col bg-[#F8F9FA] text-[#212529]">
      <header className="sticky top-0 z-40 bg-black pt-[env(safe-area-inset-top)] text-white">
        <div className={cn(leaderContainer, "flex h-14 items-center justify-between gap-3")}>
          {topBar.kind === "brand" ? (
            <>
              <Link href="/leader" className="text-lg font-bold text-[#FEBB02]">Go-Trail</Link>
              <span className="text-xs font-semibold text-neutral-300 lg:hidden">Leader</span>
            </>
          ) : (
            <>
              <div className="flex min-w-0 items-center gap-1">
                <Link href={topBar.backHref} aria-label={topBar.backLabel ?? "Quay lại"}
                  className="-ml-2 flex size-11 shrink-0 items-center justify-center rounded-[5px] hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-[#FEBB02]">
                  <ArrowLeft aria-hidden="true" className="size-6" />
                </Link>
                <div className="min-w-0">
                  <h1 className="truncate text-base font-bold leading-tight sm:text-lg">{topBar.title}</h1>
                  {topBar.subtitle && <p className="truncate text-xs text-neutral-300 sm:text-sm">{topBar.subtitle}</p>}
                </div>
              </div>
              {topBar.aside && <div className="shrink-0">{topBar.aside}</div>}
            </>
          )}
          <LeaderNav departureId={departureId} desktop />
        </div>
      </header>

      <main className={cn(leaderContainer, "flex-1 py-4 md:py-6", footer ? "pb-4" : "pb-[calc(76px+env(safe-area-inset-bottom))] lg:pb-8")}>
        {children}
      </main>

      {footer && (
        <div className="sticky bottom-[calc(60px+env(safe-area-inset-bottom))] z-30 mb-[calc(60px+env(safe-area-inset-bottom))] border-t border-[#E0E0E0] bg-[#F8F9FA] py-3 lg:bottom-0 lg:mb-0">
          <div className={leaderContainer}>{footer}</div>
        </div>
      )}

      <LeaderNav departureId={departureId} />
    </div>
  );
}

function LeaderNav({ departureId, desktop = false }: { departureId?: number; desktop?: boolean }) {
  const pathname = usePathname() ?? "";
  const scanHref = departureId ? `/leader/departures/${departureId}/scan` : "/leader/scan";
  const suppliesHref = departureId ? `/leader/supplies?departure=${departureId}` : "/leader/supplies";
  const tabs = [
    { href: "/leader", label: "Chuyến đi", icon: Footprints,
      active: pathname === "/leader" || (pathname.startsWith("/leader/departures") && !pathname.endsWith("/scan")) },
    { href: scanHref, label: "Quét QR", icon: QrCode, active: pathname === "/leader/scan" || pathname.endsWith("/scan") },
    { href: suppliesHref, label: "Vật tư", icon: Boxes, active: pathname === "/leader/supplies" },
    { href: "/leader/account", label: "Tài khoản", icon: UserRound, active: pathname.startsWith("/leader/account") },
  ];
  return (
    <nav aria-label="Điều hướng Leader" className={desktop ? "hidden shrink-0 lg:block" : "fixed inset-x-0 bottom-0 z-40 border-t border-[#E0E0E0] bg-white pb-[env(safe-area-inset-bottom)] lg:hidden"}>
      <ul className={desktop ? "flex gap-1" : cn(leaderContainer, "grid h-[60px] grid-cols-4")}>
        {tabs.map(({ href, label, icon: Icon, active }) => (
          <li key={label} className="flex">
            <Link href={href} aria-current={active ? "page" : undefined}
              className={cn("flex flex-1 items-center justify-center text-xs font-medium",
                desktop ? "min-h-10 gap-1.5 rounded-[5px] px-3 text-neutral-200 hover:bg-neutral-800" : "flex-col gap-0.5 text-[#5C636A] hover:text-[#212529]",
                active && (desktop ? "bg-neutral-800 font-bold text-[#FEBB02]" : "font-bold text-[#186734]"))}>
              <Icon aria-hidden="true" className={desktop ? "size-4" : "size-5"} />
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
