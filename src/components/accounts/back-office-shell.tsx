"use client";

import Link from "next/link";
import { signOut, useSession } from "next-auth/react";
import { useEffect, useState, type ReactNode } from "react";
import {
  Boxes, Building2, Bus, ChartNoAxesColumn, ClipboardCheck, ClipboardList, Compass,
  History, IdCard, LayoutDashboard, LogOut, Menu, ReceiptText, Settings, TicketPercent, Users, Wallet, X,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { initials, roleLabel } from "@/lib/customer-account-ui";

export type BackOfficeSection =
  | "overview"
  | "statistics"
  | "expenses"
  | "operations"
  | "customers"
  | "accounts"
  | "invoices"
  | "reconciliation"
  | "promotions"
  | "supplies"
  | "suppliers"
  | "receipts"
  | "audit"
  | "settings";

export type BackOfficeNavItem = {
  key: BackOfficeSection;
  href: string;
  label: string;
  icon: LucideIcon;
};

export type BackOfficeNavGroup = {
  id: string;
  label: string;
  items: BackOfficeNavItem[];
};

const focusYellow = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FEBB02]";

// Visibility mirrors the route groups and API roles (PRD 3.2); the server still re-checks every request.
export function backOfficeNavGroups(role: string | null | undefined): BackOfficeNavGroup[] {
  const isAdmin = role === "Admin";
  const isRouteMgr = role === "RouteMgr";
  const isHRMgr = role === "HRMgr";

  const groups: { id: string; label: string; items: (BackOfficeNavItem & { show: boolean })[] }[] = [
    {
      id: "executive",
      label: "Điều hành",
      items: [
        { key: "overview", href: "/admin", label: "Tổng quan", icon: LayoutDashboard, show: isAdmin },
        { key: "statistics", href: "/admin/statistics", label: "Thống kê", icon: ChartNoAxesColumn, show: isAdmin },
      ],
    },
    {
      id: "operations",
      label: "Vận hành & kho",
      items: [
        {
          key: isAdmin ? "operations" : "overview",
          href: "/staff",
          label: "Vận hành chuyến",
          icon: Bus,
          show: true,
        },
        {
          key: "supplies",
          href: "/staff/supplies",
          label: isRouteMgr ? "Vật tư theo chuyến" : "Kho vật tư",
          icon: Boxes,
          show: isAdmin || isRouteMgr || isHRMgr,
        },
        {
          key: "receipts",
          href: "/staff/supplies/receipts",
          label: "Phiếu nhập & hóa đơn",
          icon: ClipboardList,
          show: isAdmin || isHRMgr,
        },
        {
          key: "suppliers",
          href: "/staff/supplies/suppliers",
          label: "Nhà cung cấp",
          icon: Building2,
          show: isAdmin || isHRMgr,
        },
      ],
    },
    {
      id: "commercial",
      label: "Bán vé & tài chính",
      items: [
        { key: "invoices", href: "/staff/invoices", label: "Hóa đơn & vé", icon: ReceiptText, show: isAdmin || isRouteMgr },
        { key: "customers", href: "/staff/customers", label: "Khách hàng", icon: Users, show: isAdmin || isRouteMgr },
        { key: "reconciliation", href: "/admin/reconciliation", label: "Đối soát", icon: ClipboardCheck, show: isAdmin },
        { key: "promotions", href: "/admin/promotions", label: "Khuyến mãi", icon: TicketPercent, show: isAdmin },
        { key: "expenses", href: "/admin/expenses", label: "Chi phí vận hành", icon: Wallet, show: isAdmin },
      ],
    },
    {
      id: "system",
      label: "Hệ thống",
      items: [
        { key: "accounts", href: "/admin/accounts", label: "Tài khoản", icon: IdCard, show: isAdmin },
        { key: "audit", href: "/admin/audit", label: "Nhật ký hoạt động", icon: History, show: isAdmin },
        { key: "settings", href: "/admin/settings", label: "Cấu hình", icon: Settings, show: isAdmin },
      ],
    },
  ];

  return groups
    .map((group) => ({
      id: group.id,
      label: group.label,
      items: group.items
        .filter((item) => item.show)
        .map((item) => ({ key: item.key, href: item.href, label: item.label, icon: item.icon })),
    }))
    .filter((group) => group.items.length > 0);
}

export function backOfficeNavigation(role: string | null | undefined): BackOfficeNavItem[] {
  return backOfficeNavGroups(role).flatMap((group) => group.items);
}

// The single back-office shell (DESIGN.md 8.4, 8.6): solid #111111 sidebar on desktop, drawer menu on mobile.
// Every /staff and /admin page uses it, so navigation order stays grouped and identical across modules.
export function BackOfficeShell({
  active,
  title,
  canvasClassName,
  children,
}: {
  active: BackOfficeSection;
  title: string;
  canvasClassName?: string;
  children: ReactNode;
}) {
  const { data: session } = useSession();
  const [menuOpen, setMenuOpen] = useState(false);
  const role = session?.user?.role;
  const name = session?.user?.name ?? "Tài khoản nội bộ";
  const groups = backOfficeNavGroups(role);
  const showGroupLabels = groups.length > 1;

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  const navigation = (
    <nav aria-label="Điều hướng quản trị" className="space-y-3 px-3">
      {groups.map((group, groupIndex) => (
        <div
          key={group.id}
          className={cn(groupIndex > 0 && "border-t border-white/10 pt-2.5")}
        >
          {showGroupLabels && (
            <p className="mb-1 px-3 text-xs font-semibold text-[#94A3B8]">
              {group.label}
            </p>
          )}
          <ul className="space-y-0.5">
            {group.items.map(({ key, href, label, icon: Icon }) => {
              const current = key === active;
              return (
                <li key={`${group.id}-${key}`}>
                  <Link
                    href={href}
                    aria-current={current ? "page" : undefined}
                    onClick={() => setMenuOpen(false)}
                    className={cn(
                      "flex min-h-11 items-center gap-3 rounded-[6px] px-3 text-sm transition-colors lg:min-h-10",
                      focusYellow,
                      current
                        ? "bg-[#1E293B] font-semibold text-white"
                        : "text-[#CBD5E1] hover:bg-white/[0.06] hover:text-white",
                    )}
                  >
                    <Icon
                      aria-hidden="true"
                      className={cn("size-[18px] shrink-0", current ? "text-[#FEBB02]" : "text-[#94A3B8]")}
                    />
                    <span className="min-w-0 flex-1 truncate">{label}</span>
                    {current && <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-[#FEBB02]" />}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  const account = (
    <div className="shrink-0 border-t border-white/10 bg-[#0C0E12] px-4 py-3.5">
      <div className="flex items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-[6px] bg-[#2458A6] text-xs font-bold text-white">
          {initials(name)}
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-white">{name}</p>
          {role && (
            <span className="mt-0.5 inline-block rounded-[5px] bg-white/10 px-2 py-0.5 text-xs font-medium text-[#E2E8F0]">
              {roleLabel(role)}
            </span>
          )}
        </div>
      </div>
      <button
        type="button"
        onClick={() => signOut({ callbackUrl: "/staff/login" })}
        className={cn(
          "mt-3 flex min-h-10 w-full items-center gap-2 rounded-[6px] px-2 text-sm text-[#CBD5E1] transition-colors hover:bg-white/[0.06] hover:text-white",
          focusYellow,
        )}
      >
        <LogOut aria-hidden="true" className="size-4 text-[#94A3B8]" /> Đăng xuất
      </button>
    </div>
  );

  return (
    <div
      data-surface="backoffice"
      className={cn("min-h-dvh bg-[#F3F6FB] text-[#263449] lg:pl-60 print:bg-white print:pl-0", canvasClassName)}
    >
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-60 flex-col border-r border-white/10 bg-[#111111] print:hidden lg:flex">
        <Link
          href={role === "Admin" ? "/admin" : "/staff"}
          className={cn(
            "flex h-16 shrink-0 items-center gap-2.5 border-b border-white/10 px-4",
            focusYellow,
          )}
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-[6px] bg-[#FEBB02]/15 text-[#FEBB02]">
            <Compass aria-hidden="true" className="size-5" />
          </span>
          <span className="min-w-0">
            <span className="block text-base font-bold leading-tight text-[#FEBB02]">Go-Trail</span>
            <span className="block text-xs leading-tight text-[#A3B1C6]">Cổng nội bộ</span>
          </span>
        </Link>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-3">{navigation}</div>
        {account}
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-white/10 bg-[#111111] px-4 text-white print:hidden lg:hidden">
          <button
            type="button"
            onClick={() => setMenuOpen((value) => !value)}
            aria-expanded={menuOpen}
            aria-controls="back-office-menu"
            aria-label={menuOpen ? "Đóng menu" : "Mở menu"}
            className={cn(
              "-ml-2 flex size-11 items-center justify-center rounded-[6px] text-white transition-colors hover:bg-white/10",
              focusYellow,
            )}
          >
            {menuOpen ? <X aria-hidden="true" className="size-6" /> : <Menu aria-hidden="true" className="size-6" />}
          </button>
          <p className="min-w-0 flex-1 truncate font-semibold">{title}</p>
          <span className="flex size-8 shrink-0 items-center justify-center rounded-[6px] bg-[#2458A6] text-xs font-bold text-white">
            {initials(name)}
          </span>
        </header>

        {menuOpen && (
          <div
            aria-hidden="true"
            onClick={() => setMenuOpen(false)}
            className="fixed inset-0 top-14 z-20 bg-black/45 lg:hidden print:hidden"
          />
        )}

        <div
          id="back-office-menu"
          hidden={!menuOpen}
          className="fixed inset-x-0 top-14 z-30 max-h-[calc(100dvh-3.5rem)] overflow-y-auto overscroll-contain border-b border-white/10 bg-[#111111] pt-3 print:hidden lg:hidden"
        >
          {navigation}
          <div className="mt-3">{account}</div>
        </div>

        <main className="mx-auto w-full max-w-[1680px] px-4 py-5 sm:px-5 lg:px-6 lg:py-6">{children}</main>
      </div>
    </div>
  );
}
