"use client";

import Link from "next/link";
import { useSession, signOut } from "next-auth/react";
import { useState, useRef, useEffect } from "react";
import { RoleBadge } from "./role-badge";
import type { Role } from "@/schemas/auth";
import { Menu, X, ChevronDown, User, LogOut, LayoutDashboard } from "lucide-react";
import { getRolePortal } from "@/lib/auth-portal";
import { groupTripsForNavigation } from "@/lib/catalog-navigation";
import { CatalogNavigationList } from "@/components/catalog/catalog-navigation-list";
import { useCatalogNavigation } from "@/components/catalog/use-catalog-navigation";

export function Navbar() {
  const { data: session, status } = useSession();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [catalogMenuOpen, setCatalogMenuOpen] = useState(false);
  const [selectedTripId, setSelectedTripId] = useState<number | null>(null);
  const headerRef = useRef<HTMLElement>(null);
  const catalogTriggerRef = useRef<HTMLButtonElement>(null);
  const mobileTriggerRef = useRef<HTMLButtonElement>(null);
  const catalog = useCatalogNavigation(catalogMenuOpen || mobileMenuOpen);
  const groups = catalog.state.phase === "ready" ? groupTripsForNavigation(catalog.state.data.items) : [];
  const trips = groups.flatMap((group) => group.trips);
  const selectedTrail = trips.find((trip) => trip.trip_id === selectedTripId) ?? trips[0];

  const closeMenus = () => {
    setCatalogMenuOpen(false);
    setMobileMenuOpen(false);
  };

  useEffect(() => {
    if (!catalogMenuOpen && !mobileMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (catalogMenuOpen) catalogTriggerRef.current?.focus();
      else mobileTriggerRef.current?.focus();
      setCatalogMenuOpen(false);
      setMobileMenuOpen(false);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !headerRef.current?.contains(event.target)) {
        setCatalogMenuOpen(false);
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [catalogMenuOpen, mobileMenuOpen]);

  const role = session?.user?.role as Role | undefined;
  const isCustomer = role === "Customer";

  const dashboardPath = getRolePortal(role ?? "Customer");

  return (
    <header ref={headerRef} className="fixed top-0 left-0 right-0 z-[99999] h-[102px] bg-black text-white border-b border-white/10 flex items-center transition-all">
      <div className="w-full max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between">
        {/* Logo */}
        <Link href="/" onClick={closeMenus} className="flex items-center shrink-0">
          {/* Authentic Logo */}
          <img
            src="/ref/logo.png"
            alt="Go Trail Logo"
            width={136}
            height={64}
            className="h-12 sm:h-14 w-auto object-contain"
          />
        </Link>

        {/* Desktop Navigation */}
        <nav aria-label="Điều hướng chính" className="hidden lg:flex items-center gap-7 text-[16px] font-semibold">
          <div className="relative py-8">
            <button
              ref={catalogTriggerRef}
              type="button"
              aria-expanded={catalogMenuOpen}
              aria-controls="desktop-trip-navigation"
              onClick={() => {
                if (!catalogMenuOpen) catalog.reload();
                setMobileMenuOpen(false);
                setCatalogMenuOpen(!catalogMenuOpen);
              }}
              className={`flex items-center gap-1 transition-colors hover:text-[#FEBB02] ${
                catalogMenuOpen ? "text-[#FEBB02]" : "text-white"
              }`}
            >
              <span>Tuyến trekking</span>
              <ChevronDown className="w-4 h-4 opacity-70" />
            </button>
          </div>

          <Link
            href="/trips"
            onClick={closeMenus}
            className="text-white hover:text-[#FEBB02] transition-colors"
          >
            Danh sách tuyến
          </Link>

          {/* About Us */}
          <Link
            href="/about-us"
            onClick={closeMenus}
            className="text-white hover:text-[#FEBB02] transition-colors"
          >
            About Us
          </Link>
        </nav>

        {/* Auth / Account Buttons */}
        <div className="hidden lg:flex items-center gap-3">
          {status === "loading" ? (
            <div className="w-24 h-9 bg-neutral-800 animate-pulse rounded-full" />
          ) : session?.user ? (
            <div className="flex items-center gap-3">
              <Link
                href={dashboardPath}
                className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-neutral-900 border border-neutral-700 hover:border-[#FEBB02] transition-colors text-sm"
              >
                <div className="w-7 h-7 rounded-full bg-[#FEBB02] text-black font-bold flex items-center justify-center text-xs">
                  {isCustomer ? <User aria-hidden="true" className="size-4" /> : session.user.name?.[0] || session.user.email?.[0] || "U"}
                </div>
                <span className="font-semibold text-white max-w-[120px] truncate">
                  {isCustomer ? "Tài khoản" : session.user.name || session.user.email?.split("@")[0]}
                </span>
                {role && !isCustomer && <RoleBadge role={role} className="text-[11px] py-0 px-2" />}
              </Link>
              <button
                type="button"
                onClick={() => signOut({ callbackUrl: "/" })}
                title="Đăng xuất"
                className="p-2 text-neutral-400 hover:text-red-400 transition-colors"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                href="/login"
                className="px-4 py-2 rounded-full text-sm font-bold text-white hover:text-[#FEBB02] transition-colors"
              >
                Đăng nhập
              </Link>
              <Link
                href="/register"
                className="px-5 py-2 rounded-full text-sm font-bold bg-[#FEBB02] text-black hover:bg-[#E5A800] transition-transform hover:scale-105 shadow-md"
              >
                Đăng ký
              </Link>
            </div>
          )}
        </div>

        {/* Mobile menu trigger */}
        <div className="flex items-center gap-2 lg:hidden">
          {session?.user && (
            <Link
              href={dashboardPath}
              className="p-2 rounded-full bg-neutral-900 text-[#FEBB02]"
              title="Tài khoản"
            >
              <User className="w-5 h-5" />
            </Link>
          )}
          <button
            ref={mobileTriggerRef}
            type="button"
            onClick={() => {
              if (!mobileMenuOpen) catalog.reload();
              setCatalogMenuOpen(false);
              setMobileMenuOpen(!mobileMenuOpen);
            }}
            className="p-2 text-white hover:text-[#FEBB02] focus:outline-none"
            aria-label="Toggle Menu"
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-navigation"
          >
            {mobileMenuOpen ? <X className="w-7 h-7" /> : <Menu className="w-7 h-7" />}
          </button>
        </div>
      </div>

      {/* Mega Menu Overlay (Desktop) */}
      {catalogMenuOpen && (
        <div
          id="desktop-trip-navigation"
          className="hidden lg:block absolute top-[102px] left-0 right-0 max-h-[calc(100dvh-102px)] overflow-y-auto bg-[#000000] border-t border-b border-neutral-800 shadow-2xl z-50 text-white animate-in fade-in duration-150"
        >
          <div className="max-w-[1280px] mx-auto px-8 py-8">
            <div className="grid grid-cols-12 gap-8 items-start">
              {/* Left Column: Trail List */}
              <div className="col-span-5 min-w-0 border-r border-neutral-800 pr-6 max-h-[460px] overflow-y-auto">
                <p className="text-xs uppercase tracking-widest text-[#FEBB02] font-extrabold mb-4">Các tuyến trekking</p>
                <CatalogNavigationList catalog={catalog} onNavigate={closeMenus}
                  onPreview={(trip) => setSelectedTripId(trip.trip_id)} selectedTripId={selectedTrail?.trip_id} />
              </div>

              {/* Right Column: Preview Detail & Image */}
              <div className="col-span-7 min-w-0 pl-4">
                {selectedTrail ? (
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-4">
                      <h3 className="min-w-0 break-words text-2xl font-black text-white">
                        {selectedTrail.name}
                      </h3>
                      <Link
                        href={selectedTrail.href}
                        onClick={closeMenus}
                        className="shrink-0 text-xs font-bold uppercase tracking-wider text-[#FEBB02] hover:underline"
                      >
                        Xem chi tiết →
                      </Link>
                    </div>

                    <p className="text-sm text-neutral-300 leading-relaxed min-h-[70px]">
                      {selectedTrail.location_name} · {selectedTrail.city}
                    </p>

                    <div className="relative h-56 rounded-xl overflow-hidden bg-neutral-900 border border-neutral-800">
                      {selectedTrail.cover_image_url ? (
                        <img
                          src={selectedTrail.cover_image_url}
                          alt={selectedTrail.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-neutral-500 text-sm">
                          Go Trail Bus Experience
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="text-neutral-500 text-sm py-12 text-center">
                    Chọn tuyến trong danh sách để xem chi tiết.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div id="mobile-navigation" className="lg:hidden fixed inset-0 top-[102px] bg-black/95 z-50 p-6 overflow-y-auto border-t border-neutral-800 animate-in slide-in-from-top-2 duration-200">
          <div className="space-y-6">
            <div>
              <h4 className="text-xs uppercase tracking-widest text-[#FEBB02] font-black mb-3">
                Các tuyến trekking
              </h4>
              <div className="grid grid-cols-1 gap-2 pl-2">
                <CatalogNavigationList catalog={catalog} onNavigate={closeMenus} />
              </div>
            </div>

            <div className="pt-2 border-t border-neutral-800 space-y-3">
              <Link
                href="/trips"
                onClick={() => setMobileMenuOpen(false)}
                className="block text-base font-bold text-white hover:text-[#FEBB02]"
              >
                Danh sách tuyến
              </Link>
              <Link
                href="/about-us"
                onClick={() => setMobileMenuOpen(false)}
                className="block text-base font-bold text-white hover:text-[#FEBB02]"
              >
                About Us
              </Link>
            </div>

            {/* Mobile Auth */}
            <div className="pt-4 border-t border-neutral-800">
              {session?.user ? (
                <div className="space-y-3">
                  {!isCustomer && <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-[#FEBB02] text-black font-black flex items-center justify-center">
                      {session.user.name?.[0] || session.user.email?.[0] || "U"}
                    </div>
                    <div>
                      <div className="font-bold text-white">{session.user.name}</div>
                      <div className="text-xs text-neutral-400">{session.user.email}</div>
                    </div>
                  </div>}
                  <Link
                    href={dashboardPath}
                    onClick={() => setMobileMenuOpen(false)}
                    className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-neutral-900 border border-neutral-700 text-sm font-bold text-white"
                  >
                    {isCustomer ? <User aria-hidden="true" className="size-4 text-[#FEBB02]" /> : <LayoutDashboard aria-hidden="true" className="size-4 text-[#FEBB02]" />}
                    <span>{isCustomer ? "Tài khoản" : "Bảng điều khiển"}</span>
                  </Link>
                  <button
                    type="button"
                    onClick={() => signOut({ callbackUrl: "/" })}
                    className="w-full py-2.5 rounded-xl bg-red-950/40 border border-red-900 text-sm font-bold text-red-300 flex items-center justify-center gap-2"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Đăng xuất</span>
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <Link
                    href="/login"
                    onClick={() => setMobileMenuOpen(false)}
                    className="py-3 text-center rounded-xl font-bold bg-neutral-900 text-white border border-neutral-700"
                  >
                    Đăng nhập
                  </Link>
                  <Link
                    href="/register"
                    onClick={() => setMobileMenuOpen(false)}
                    className="py-3 text-center rounded-xl font-bold bg-[#FEBB02] text-black"
                  >
                    Đăng ký
                  </Link>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
