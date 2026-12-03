"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { AlertTriangle, ArrowRight, CalendarDays, CheckCircle2, CircleAlert, PackageX, RefreshCw } from "lucide-react";
import { Notice, SkeletonRows, buttonOutline } from "@/components/accounts/ui-parts";
import { useLoad } from "@/components/accounts/use-load";
import { cn } from "@/lib/utils";
import { describeFailure, formatCount } from "@/lib/customer-account-ui";
import {
  DASHBOARD_PERIODS, barHeightPercent, buildChartScale, dailySeries, dashboardClient, formatIsoDate, formatMoney,
  formatShortDate, formatVndCompact, growth, isUnauthorizedError, isUnauthorizedLoad, parseVnd, percent, periodRange,
  previousRange, ratioPercent, routeBreakdown, watchUnauthorized, type DashboardPeriod, type RevenueReport,
  type StaffDashboard,
} from "@/lib/admin-insights-ui";
import type { Page, TripSummaryDto } from "@/schemas/catalog";
import { FinanceReportView } from "./finance-report";

const ZERO = BigInt(0);
const focusBlue = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2458A6]";

// Q04 dashboard on the SCRUM-45/46 APIs: revenue follows payment receipt date; paid invoice counts follow creation date (PRD 7.3).
export function AdminDashboard({ section = "overview" }: { section?: "overview" | "statistics" }) {
  const { data: session, status: sessionStatus } = useSession();
  const [revokedKey, setRevokedKey] = useState<string | null>(null);
  const actorKey = sessionStatus === "authenticated" && session?.user
    ? `${session.user.user_id}:${session.user.auth_version}`
    : null;

  if (revokedKey !== null && (sessionStatus === "unauthenticated" || (actorKey !== null && revokedKey !== actorKey))) {
    setRevokedKey(null);
  }

  const reportUnauthorized = useCallback(() => {
    setRevokedKey(actorKey);
  }, [actorKey]);

  if (sessionStatus === "loading") return <SkeletonRows />;
  if (sessionStatus !== "authenticated" || !session?.user || !actorKey || revokedKey === actorKey) {
    return (
      <Notice tone="danger" title="Phiên đăng nhập đã kết thúc"
        action={<Link href={section === "statistics" ? "/staff/login?callbackUrl=/admin/statistics" : "/staff/login?callbackUrl=/admin"} className={buttonOutline}>Đăng nhập lại</Link>}>
        Vui lòng đăng nhập lại để tiếp tục xem số liệu quản trị.
      </Notice>
    );
  }
  if (session.user.role !== "Admin") {
    return (
      <Notice tone="danger" title="Bạn không có quyền xem bảng điều khiển">
        Trang này chỉ dành cho quản trị viên.
      </Notice>
    );
  }

  if (section === "statistics") {
    return (
      <div className="space-y-6">
        <header>
          <h1 className="text-2xl font-bold tracking-tight text-[#263449]">Thống kê</h1>
          <p className="mt-1 text-sm text-[#3D4E66]">
            So sánh thu chi qua 3 năm, đối chiếu tiền vé theo kỳ và theo dõi hoạt động nghiệp vụ.
          </p>
        </header>
        <FinanceReportView key={actorKey} onUnauthorized={reportUnauthorized} />
      </div>
    );
  }
  return <AdminDashboardView key={actorKey} actorKey={actorKey} reportUnauthorized={reportUnauthorized} />;
}

function AdminDashboardView({ actorKey, reportUnauthorized }: { actorKey: string; reportUnauthorized: () => void }) {
  const [period, setPeriod] = useState<DashboardPeriod>("month");
  const [now, setNow] = useState(() => new Date());
  const range = periodRange(period, now);
  const previous = previousRange(range);
  const periodLabel = DASHBOARD_PERIODS.find((item) => item.value === period)?.label ?? "Tháng này";

  const load = useLoad<Loaded>(JSON.stringify(["admin-dashboard", actorKey, range]), async (signal) => {
    const [daily, byTrip, prior, operations, trips] = await Promise.all([
      watchUnauthorized(dashboardClient.revenue(range, "day", signal), signal, reportUnauthorized),
      watchUnauthorized(dashboardClient.revenue(range, "trip", signal), signal, reportUnauthorized),
      watchUnauthorized(dashboardClient.revenue(previous, "day", signal), signal, reportUnauthorized),
      watchUnauthorized(dashboardClient.operations(range, signal), signal, reportUnauthorized),
      watchUnauthorized(dashboardClient.trips(signal), signal, reportUnauthorized).catch((cause) => {
        if (isUnauthorizedError(cause)) throw cause;
        return null;
      }), // names only; fall back to "Tuyến #id"
    ]);
    return { daily, byTrip, prior, operations, trips };
  });

  const refresh = () => { setNow(new Date()); load.reload(); };
  const state = load.state;
  const data = state.phase === "ready" ? state.data : undefined;
  const unauthorized = isUnauthorizedLoad(state);
  const isError = state.phase === "error" && !unauthorized;

  useEffect(() => {
    if (unauthorized) reportUnauthorized();
  }, [unauthorized, reportUnauthorized]);

  if (unauthorized) return null;

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-[#263449]">Tổng quan</h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[#3D4E66]">
            <CalendarDays aria-hidden="true" className="size-4 shrink-0 text-[#2458A6]" />
            <span>
              Kỳ đang xem: <strong className="font-semibold text-[#263449]">{periodLabel}</strong>
            </span>
            <span aria-hidden="true" className="text-[#8FA0B8]">·</span>
            <span className="tabular-nums text-[#263449] whitespace-nowrap">{formatIsoDate(range.from)} – {formatIsoDate(range.to)}</span>
          </p>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center xl:shrink-0 xl:flex-nowrap">
          <div role="group" aria-label="Khoảng thời gian"
            className="grid grid-cols-2 gap-1 rounded-[8px] border border-[#D8E2EF] bg-white p-1 sm:flex sm:flex-nowrap">
            {DASHBOARD_PERIODS.map((item) => {
              const active = period === item.value;
              return (
                <button key={item.value} type="button" onClick={() => setPeriod(item.value)} aria-pressed={active}
                  className={cn(
                    "inline-flex min-h-10 cursor-pointer items-center justify-center rounded-[5px] px-2.5 text-sm font-semibold whitespace-nowrap transition-colors",
                    focusBlue,
                    active
                      ? "bg-[#2458A6] text-white hover:bg-[#1D498C]"
                      : "text-[#3D4E66] hover:bg-[#E8EEF8] hover:text-[#263449]",
                  )}>
                  {item.label}
                </button>
              );
            })}
          </div>

          <button type="button" onClick={refresh} disabled={state.phase === "loading"}
            className={cn(
              "inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-[8px] border border-[#D8E2EF] bg-white px-3.5 text-sm font-semibold text-[#263449] whitespace-nowrap transition-colors hover:bg-[#E8EEF8] disabled:cursor-not-allowed disabled:opacity-60",
              focusBlue,
            )}>
            <RefreshCw aria-hidden="true" className={cn("size-4 text-[#2458A6]", state.phase === "loading" && "animate-spin motion-reduce:animate-none")} />
            Làm mới
          </button>
        </div>
      </header>

      {isError && (() => {
        const failure = describeFailure(state.code, state.status);
        return (
          <Notice tone="danger" title={failure.title === "Không tìm thấy tài khoản" ? "Không tải được số liệu" : failure.title}
            action={failure.signIn
              ? <Link href="/staff/login?callbackUrl=/admin" className={buttonOutline}>Đăng nhập lại</Link>
              : (failure.retryable || state.status >= 500 || state.status === 0
                ? <button type="button" onClick={refresh} className={buttonOutline}>Thử lại</button> : undefined)}>
            {state.status >= 500 || state.status === 0 ? "Máy chủ báo cáo chưa phản hồi. Vui lòng thử lại." : failure.detail}
          </Notice>
        );
      })()}

      <SummaryStrip data={data} previous={previous} isError={isError} />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 xl:items-stretch">
        <div className="order-1 flex flex-col xl:order-2 xl:col-span-5">
          <ActionQueuePanel data={data} isError={isError} onRetry={refresh} />
        </div>
        <div className="order-2 flex flex-col xl:order-1 xl:col-span-7">
          <RevenueTrendChart data={data} range={range} isError={isError} onRetry={refresh} />
        </div>
      </div>

      <RouteBreakdownSection data={data} isError={isError} onRetry={refresh} />
    </div>
  );
}

type Loaded = { daily: RevenueReport; byTrip: RevenueReport; prior: RevenueReport; operations: StaffDashboard; trips: Page<TripSummaryDto> | null };

function hasAnyPeriodActivity(data: Loaded): boolean {
  const totals = data.daily.totals;
  const ops = data.operations.operations;
  return parseVnd(totals.ticket_revenue) > ZERO
    || totals.paid > 0
    || totals.pending > 0
    || totals.expired > 0
    || ops.departures > 0;
}

function SectionUnavailable({ onRetry, compact }: { onRetry: () => void; compact?: boolean }) {
  return (
    <div className={cn(
      "flex flex-col items-center justify-center gap-2.5 rounded-[6px] border border-[#D8E2EF] bg-[#F3F6FB]/80 text-center",
      compact ? "py-10 px-4" : "py-8 px-4",
    )}>
      <p className="text-sm text-[#3D4E66]">Không tải được dữ liệu cho mục này.</p>
      <button type="button" onClick={onRetry}
        className={cn("inline-flex min-h-9 items-center justify-center rounded-[5px] border border-[#D8E2EF] bg-white px-3 text-xs font-semibold text-[#2458A6] transition-colors hover:bg-[#E8EEF8]", focusBlue)}>
        Thử lại
      </button>
    </div>
  );
}

function SummaryStrip({ data, previous, isError }: {
  data?: Loaded;
  previous: { from: string; to: string };
  isError: boolean;
}) {
  if (isError) {
    return (
      <section aria-label="Chỉ số chính" className="rounded-[8px] border border-[#D8E2EF] bg-[#E8EEF8]/75">
        <div className="grid grid-cols-1 divide-y divide-[#D8E2EF] md:grid-cols-3 md:divide-x md:divide-y-0">
          {["Tổng thu vé", "Hóa đơn đã thanh toán", "Chuyến khởi hành"].map((label) => (
            <div key={label} className="min-w-0 p-4 sm:p-5">
              <p className="text-sm font-medium text-[#3D4E66]">{label}</p>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-[#263449]">—</p>
              <p className="mt-1.5 text-xs text-[#3D4E66]">Không tải được dữ liệu</p>
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (!data) {
    return (
      <div role="status" aria-label="Đang tải số liệu" className="rounded-[8px] border border-[#D8E2EF] bg-[#E8EEF8]/75">
        <div className="grid grid-cols-1 divide-y divide-[#D8E2EF] md:grid-cols-3 md:divide-x md:divide-y-0">
          {[0, 1, 2].map((index) => (
            <div key={index} className="space-y-2.5 p-4 sm:p-5">
              <div className="h-3.5 w-28 animate-pulse rounded bg-[#D8E2EF]" />
              <div className="h-7 w-36 animate-pulse rounded bg-white/80" />
              <div className="h-3.5 w-44 animate-pulse rounded bg-[#D8E2EF]/75" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  const totals = data.daily.totals;
  const change = growth(totals.ticket_revenue, data.prior.totals.ticket_revenue);
  const negativeGrowth = change !== null && change.startsWith("-");
  const ops = data.operations.operations;
  const validTickets = data.operations.passengers?.valid_tickets ?? 0;
  const checkedIn = data.operations.passengers?.checked_in ?? 0;

  return (
    <div className="space-y-2">
      <section aria-label="Chỉ số chính" className="rounded-[8px] border border-[#D8E2EF] bg-[#E8EEF8]/75">
        <div className="grid grid-cols-1 divide-y divide-[#D8E2EF] md:grid-cols-3 md:divide-x md:divide-y-0">
          <div className="min-w-0 p-4 sm:p-5">
            <p className="text-sm font-medium text-[#3D4E66]">Tổng thu vé</p>
            <p className="mt-1.5 text-xl font-bold tabular-nums tracking-tight text-[#263449] break-words sm:text-2xl">
              {formatMoney(totals.ticket_revenue)}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
              {change ? (
                <span className={cn(
                  "inline-flex items-center rounded-[5px] px-2 py-0.5 text-xs font-semibold tabular-nums",
                  negativeGrowth ? "bg-[#FFEBEE] text-[#C62828]" : "bg-[#E8F5E9] text-[#186734]",
                )}>
                  {change} so với kỳ trước
                </span>
              ) : (
                <span className="text-xs font-medium text-[#3D4E66]">Chưa có doanh thu kỳ trước để đối chiếu</span>
              )}
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-[#3D4E66]">
              Tính theo ngày ghi nhận thanh toán thành công đầu tiên
              {change ? ` (đối chiếu ${formatIsoDate(previous.from)} – ${formatIsoDate(previous.to)})` : ""}.
            </p>
          </div>

          <div className="min-w-0 p-4 sm:p-5">
            <p className="text-sm font-medium text-[#3D4E66]">Hóa đơn đã thanh toán</p>
            <p className="mt-1.5 text-xl font-bold tabular-nums tracking-tight text-[#263449] sm:text-2xl">
              {formatCount(totals.paid)} hóa đơn
            </p>
            <p className="mt-2 text-xs leading-relaxed text-[#3D4E66]">
              {formatCount(totals.paid)} hóa đơn tạo trong kỳ hiện đã thanh toán
            </p>
            <p className="mt-1 text-xs tabular-nums text-[#3D4E66]">
              Chờ thanh toán: {formatCount(totals.pending)} · Hết hạn giữ ghế: {formatCount(totals.expired)}
            </p>
          </div>

          <div className="min-w-0 p-4 sm:p-5">
            <p className="text-sm font-medium text-[#3D4E66]">Chuyến khởi hành</p>
            <p className="mt-1.5 text-xl font-bold tabular-nums tracking-tight text-[#263449] sm:text-2xl">
              {formatCount(ops.departures)} chuyến
            </p>
            <p className="mt-2 text-xs leading-relaxed tabular-nums text-[#3D4E66]">
              {ops.departures > 0
                ? `${formatCount(ops.seats_sold)}/${formatCount(ops.seats)} ghế đã bán (${percent(ops.seats_sold, ops.seats)}) · ${formatCount(ops.vehicles)} xe · ${formatCount(ops.staff)} nhân sự`
                : "Chưa có chuyến khởi hành trong kỳ này."}
            </p>
            {ops.departures > 0 && (
              <p className="mt-1 text-xs tabular-nums text-[#3D4E66]">
                Đã check-in: {formatCount(checkedIn)}/{formatCount(validTickets)} vé hợp lệ
              </p>
            )}
          </div>
        </div>
      </section>

      <details className="px-1 text-xs text-[#3D4E66]">
        <summary className={cn("w-fit cursor-pointer rounded py-1.5 font-semibold text-[#2458A6] underline underline-offset-4 hover:text-[#1A4280]", focusBlue)}>
          Cách tính doanh thu
        </summary>
        <p className="pb-1 leading-relaxed text-[#3D4E66]">
          Doanh thu vé và thực nhận tính theo ngày ghi nhận thanh toán; số hóa đơn đã thanh toán tính theo ngày tạo hóa đơn. Thực nhận {formatMoney(totals.received)} · chuyển thừa {formatMoney(totals.surplus)} (theo dõi ở đối soát, không cộng vào doanh thu vé).
        </p>
      </details>
    </div>
  );
}

type QueueItem = {
  key: "review" | "stock";
  urgent: boolean;
  severity: "warning" | "danger" | "ok";
  title: string;
  description: string;
  href: string;
  actionLabel: string;
  badgeText: string;
};

function ActionQueuePanel({ data, isError, onRetry }: { data?: Loaded; isError: boolean; onRetry: () => void }) {
  const needsReviewCount = data?.daily.totals.needs_review_count ?? 0;
  const needsReviewAmount = data?.daily.totals.needs_review_amount ?? "0";
  const lowStockItems = data?.operations.warehouse_low_stock_now?.items ?? [];
  const hasMoreLowStock = Boolean(data?.operations.warehouse_low_stock_now?.next_cursor);
  const outOfStockCount = lowStockItems.filter((item) => item.on_hand <= 0).length;
  const activeCount = (needsReviewCount > 0 ? 1 : 0) + (lowStockItems.length > 0 ? 1 : 0);
  const hasUrgent = activeCount > 0;
  const hasActivity = data ? hasAnyPeriodActivity(data) : false;

  const items: QueueItem[] = data
    ? ([
        {
          key: "review",
          urgent: needsReviewCount > 0,
          severity: needsReviewCount > 0 ? "warning" : "ok",
          title: needsReviewCount > 0
            ? `${formatCount(needsReviewCount)} thanh toán cần rà soát`
            : "Không có thanh toán cần rà soát",
          description: needsReviewCount > 0
            ? `Tổng ${formatMoney(needsReviewAmount)} chuyển khoản chưa khớp hóa đơn trong kỳ.`
            : hasActivity
              ? "Mọi giao dịch chuyển khoản trong kỳ đã khớp hóa đơn."
              : "Chưa phát sinh thanh toán chờ đối soát trong kỳ này.",
          href: "/admin/reconciliation",
          actionLabel: "Mở đối soát",
          badgeText: needsReviewCount > 0 ? "Cần đối soát" : "Đã khớp",
        },
        {
          key: "stock",
          urgent: lowStockItems.length > 0,
          severity: outOfStockCount > 0 ? "danger" : lowStockItems.length > 0 ? "warning" : "ok",
          title: lowStockItems.length > 0
            ? `${formatCount(lowStockItems.length)}${hasMoreLowStock ? "+" : ""} vật tư sắp hết`
            : "Kho vật tư đang đủ",
          description: lowStockItems.length > 0
            ? lowStockItems.slice(0, 3).map((item) => `${item.name} (${item.on_hand} ${item.unit})`).join(", ")
            : "Không có vật tư nào dưới ngưỡng cảnh báo hiện tại.",
          href: "/staff/supplies",
          actionLabel: "Mở kho vật tư",
          badgeText: outOfStockCount > 0 ? "Hết tồn kho" : lowStockItems.length > 0 ? "Dưới ngưỡng" : "Đủ ngưỡng",
        },
      ] satisfies QueueItem[]).sort((a, b) => Number(b.urgent) - Number(a.urgent))
    : [];

  return (
    <section
      aria-labelledby="todo-heading"
      className={cn(
        "flex h-full flex-col justify-between rounded-[8px] border p-4 sm:p-5",
        hasUrgent ? "border-[#E6C775] bg-[#FFF8E1]" : "border-[#D8E2EF] bg-white",
      )}
    >
      <div>
        <div className={cn(
          "flex flex-wrap items-center justify-between gap-2 border-b pb-3",
          hasUrgent ? "border-[#E6C775]/80" : "border-[#D8E2EF]",
        )}>
          <h2 id="todo-heading" className="text-base font-bold text-[#263449]">Việc cần xử lý</h2>
          {data && (
            <span className={cn(
              "inline-flex items-center whitespace-nowrap rounded-[5px] px-2.5 py-0.5 text-xs font-semibold",
              hasUrgent
                ? "border border-[#E6C775] bg-[#FEF0C3] text-[#7A4F01]"
                : hasActivity
                  ? "bg-[#E8F5E9] text-[#186734]"
                  : "bg-[#E8EEF8] text-[#263449]",
            )}>
              {hasUrgent
                ? `${activeCount} đầu việc chờ xử lý`
                : hasActivity
                  ? "Không có việc tồn đọng"
                  : "Không có việc chờ xử lý"}
            </span>
          )}
        </div>

        {isError ? (
          <div className="pt-4">
            <SectionUnavailable onRetry={onRetry} />
          </div>
        ) : !data ? (
          <div role="status" aria-label="Đang tải việc cần xử lý" className="space-y-4 pt-4">
            {[0, 1].map((index) => (
              <div key={index} className="space-y-2 border-b border-[#E8EEF8] pb-4 last:border-b-0 last:pb-0">
                <div className="h-4 w-44 animate-pulse rounded bg-[#E8EEF8]" />
                <div className="h-3.5 w-60 animate-pulse rounded bg-[#F3F6FB]" />
              </div>
            ))}
          </div>
        ) : (
          <ul className={cn("divide-y", hasUrgent ? "divide-[#E6C775]/70" : "divide-[#E8EEF8]")}>
            {items.map((item, index) => {
              const Icon = item.key === "stock"
                ? (item.urgent ? PackageX : CheckCircle2)
                : (item.urgent ? AlertTriangle : hasActivity ? CheckCircle2 : CircleAlert);
              const isPrimaryUrgent = item.urgent && index === 0;
              return (
                <li key={item.key} className="flex flex-col gap-3 py-3.5 first:pt-4 last:pb-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className={cn(
                      "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-[6px] border",
                      item.severity === "danger"
                        ? "border-[#F5B7B1] bg-[#FFEBEE] text-[#C62828]"
                        : item.severity === "warning"
                          ? "border-[#E6C775] bg-white text-[#8A5A00]"
                          : hasActivity
                            ? "border-[#C8E6C9] bg-[#E8F5E9] text-[#186734]"
                            : "border-[#D8E2EF] bg-[#F3F6FB] text-[#3D4E66]",
                    )}>
                      <Icon aria-hidden="true" className="size-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className={cn(
                          "text-sm font-bold",
                          item.severity === "danger"
                            ? "text-[#C62828]"
                            : item.severity === "warning"
                              ? "text-[#7A4F01]"
                              : "text-[#263449]",
                        )}>
                          {item.title}
                        </p>
                      </div>
                      <p className={cn("mt-1 text-xs leading-relaxed", item.urgent ? "text-[#4A380D]" : "text-[#3D4E66]")}>
                        {item.description}
                      </p>
                    </div>
                  </div>

                  <div className="shrink-0 pl-11 sm:pl-0">
                    {item.urgent ? (
                      <Link
                        href={item.href}
                        className={cn(
                          "inline-flex min-h-10 items-center gap-1.5 rounded-[6px] px-3 text-xs font-semibold whitespace-nowrap transition-colors",
                          focusBlue,
                          isPrimaryUrgent
                            ? "bg-[#2458A6] text-white hover:bg-[#1D498C]"
                            : "border border-[#D8E2EF] bg-white text-[#2458A6] hover:border-[#2458A6] hover:bg-[#E8EEF8]",
                        )}
                      >
                        {item.actionLabel}
                        <ArrowRight aria-hidden="true" className="size-3.5" />
                      </Link>
                    ) : (
                      <Link
                        href={item.href}
                        className={cn(
                          "inline-flex min-h-10 items-center text-xs font-semibold whitespace-nowrap text-[#2458A6] underline underline-offset-4 hover:text-[#1A4280]",
                          focusBlue,
                        )}
                      >
                        {item.actionLabel}
                      </Link>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {data && (
        <p className={cn(
          "mt-3 border-t pt-3 text-xs",
          hasUrgent ? "border-[#E6C775]/70 text-[#5D4612]" : "border-[#E8EEF8] text-[#3D4E66]",
        )}>
          Đối soát tính theo kỳ đang xem; tồn kho vật tư phản ánh tình trạng hiện tại.
        </p>
      )}
    </section>
  );
}

function RevenueTrendChart({ data, range, isError, onRetry }: {
  data?: Loaded;
  range: { from: string; to: string };
  isError: boolean;
  onRetry: () => void;
}) {
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [hoveredDate, setHoveredDate] = useState<string | null>(null);
  const days = data ? dailySeries(range, data.daily) : [];
  const scale = buildChartScale(days.map((day) => day.amount));
  const hasRevenue = scale.max > ZERO;
  const selectedDay = days.find((day) => day.date === selectedDate) ?? null;
  const hoveredDay = days.find((day) => day.date === hoveredDate) ?? null;
  const readoutDay = hoveredDay ?? selectedDay;
  const midDay = days.length >= 10 ? days[Math.floor((days.length - 1) / 2)] : null;

  return (
    <section aria-labelledby="chart-heading" className="flex h-full flex-col justify-between rounded-[8px] border border-[#D8E2EF] bg-white p-4 sm:p-5">
      <div className="mb-4 flex flex-col gap-2 border-b border-[#D8E2EF] pb-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 id="chart-heading" className="text-base font-bold text-[#263449]">Xu hướng thu vé theo ngày</h2>
          <p className="mt-0.5 text-xs text-[#3D4E66]">Tính theo ngày nhận khoản thanh toán đầu tiên của hóa đơn đã thanh toán.</p>
        </div>
        <p className="inline-flex shrink-0 items-center gap-2 text-xs font-medium text-[#3D4E66]">
          <span aria-hidden="true" className="size-3 rounded-[2px] bg-[#2458A6]" /> Thu vé (VND)
        </p>
      </div>

      {isError ? (
        <SectionUnavailable compact onRetry={onRetry} />
      ) : !data ? (
        <div role="status" aria-label="Đang tải biểu đồ" className="h-52 animate-pulse rounded-[6px] bg-[#E8EEF8]/70" />
      ) : !hasRevenue ? (
        <div className="py-12 px-4 text-center">
          <p className="text-sm font-semibold text-[#263449]">Chưa có doanh thu vé trong kỳ này.</p>
          <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-[#3D4E66]">
            Chưa phát sinh khoản thanh toán thành công từ {formatIsoDate(range.from)} đến {formatIsoDate(range.to)}. Chọn kỳ khác hoặc kiểm tra hóa đơn chờ thanh toán ở mục Hóa đơn &amp; vé.
          </p>
        </div>
      ) : (
        <div>
          <div role="region" aria-label="Biểu đồ xu hướng thu vé theo ngày" className="overflow-x-auto pb-1">
            <div className="pt-3" style={{ minWidth: days.length > 8 ? days.length * 18 : undefined }}>
              <div className={cn(
                "relative flex h-48 items-end gap-1 border-b border-[#D8E2EF] pl-16 sm:pl-20",
                days.length === 1 && "justify-center",
              )}>
                {scale.ticks.map((tick) => (
                  <div key={tick.key} aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 border-t border-dashed border-[#D8E2EF]/90"
                    style={{ bottom: `${tick.bottomPercent}%` }}>
                    <span className="absolute -top-2.5 left-0 bg-white pr-2 text-xs tabular-nums text-[#3D4E66]">
                      {formatVndCompact(tick.value)}
                    </span>
                  </div>
                ))}

                {days.map((day) => {
                  const amount = parseVnd(day.amount);
                  const height = barHeightPercent(amount, scale.max);
                  const isSelected = selectedDay?.date === day.date;
                  const isActive = readoutDay?.date === day.date;
                  return (
                    <button
                      key={day.date}
                      type="button"
                      onClick={() => {
                        if (isSelected) {
                          setSelectedDate(null);
                          setHoveredDate(null);
                        } else {
                          setSelectedDate(day.date);
                        }
                      }}
                      onFocus={() => setHoveredDate(day.date)}
                      onBlur={() => setHoveredDate((prev) => (prev === day.date ? null : prev))}
                      onMouseEnter={() => setHoveredDate(day.date)}
                      onMouseLeave={() => setHoveredDate((prev) => (prev === day.date ? null : prev))}
                      aria-pressed={isSelected}
                      aria-label={`${formatIsoDate(day.date)}: ${formatMoney(day.amount)}`}
                      title={`${formatIsoDate(day.date)}: ${formatMoney(day.amount)}`}
                      className={cn(
                        "group relative z-10 flex h-full items-end justify-center rounded-t-[4px] px-0.5 pt-2 transition-colors",
                        days.length === 1 ? "w-20" : "flex-1",
                        focusBlue,
                        isSelected ? "bg-[#E8EEF8]" : isActive ? "bg-[#E8EEF8]/65" : "hover:bg-[#F3F6FB]",
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          "w-full rounded-t-[3px] transition-all",
                          days.length === 1 ? "max-w-[44px]" : "max-w-[24px]",
                          amount > ZERO
                            ? isSelected
                              ? "bg-[#1A4280] ring-2 ring-[#FEBB02] ring-offset-1"
                              : isActive
                                ? "bg-[#1A4280]"
                                : "bg-[#2458A6] group-hover:bg-[#1A4280]"
                            : isSelected
                              ? "bg-[#2458A6] ring-1 ring-[#FEBB02]"
                              : isActive
                                ? "bg-[#2458A6]"
                                : "bg-[#D8E2EF]",
                        )}
                        style={{ height: height > 0 ? `${height}%` : "2px" }}
                      />
                    </button>
                  );
                })}
              </div>

              <div aria-hidden="true" className={cn(
                "flex gap-1 pl-16 pr-1 pt-2 text-xs tabular-nums text-[#3D4E66] sm:pl-20",
                days.length <= 7 ? "" : "justify-between",
              )}>
                {days.length <= 7 ? (
                  days.map((day) => {
                    const isActive = readoutDay?.date === day.date;
                    return (
                      <span key={day.date} className={cn(
                        "text-center whitespace-nowrap",
                        days.length === 1 ? "w-20 mx-auto" : "flex-1",
                        isActive ? "font-bold text-[#2458A6]" : "font-medium text-[#3D4E66]",
                      )}>
                        {formatShortDate(day.date)}
                      </span>
                    );
                  })
                ) : (
                  <>
                    <span>{formatShortDate(range.from)}</span>
                    {midDay && <span>{formatShortDate(midDay.date)}</span>}
                    <span>{formatShortDate(range.to)}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <p aria-live="polite" className="mt-3 min-h-5 border-t border-[#E8EEF8] pt-2.5 text-xs text-[#263449]">
            {readoutDay ? (
              <>
                <span className="font-semibold">Ngày {formatIsoDate(readoutDay.date)}:</span>{" "}
                <strong className="tabular-nums text-[#2458A6]">{formatMoney(readoutDay.amount)}</strong>
              </>
            ) : (
              <span className="text-[#3D4E66]">Chạm, di chuột hoặc dùng bàn phím chọn cột ngày để xem số thu chi tiết.</span>
            )}
          </p>

          <table className="sr-only">
            <caption>Xu hướng thu vé theo ngày</caption>
            <tbody>{days.map((day) => <tr key={day.date}><th>{formatIsoDate(day.date)}</th><td>{formatMoney(day.amount)}</td></tr>)}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function RouteBreakdownSection({ data, isError, onRetry }: { data?: Loaded; isError: boolean; onRetry: () => void }) {
  return (
    <section aria-labelledby="routes-heading" className="rounded-[8px] border border-[#D8E2EF] bg-white p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[#D8E2EF] pb-3">
        <div>
          <h2 id="routes-heading" className="text-base font-bold text-[#263449]">Doanh thu theo tuyến</h2>
          <p className="mt-0.5 text-xs text-[#3D4E66]">Tỷ trọng đóng góp của các tuyến có doanh thu trong kỳ.</p>
        </div>
        <Link href="/admin/statistics"
          className={cn("inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-[#2458A6] underline underline-offset-4 hover:text-[#1A4280]", focusBlue)}>
          Xem thống kê
          <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      </div>

      {isError ? (
        <SectionUnavailable compact onRetry={onRetry} />
      ) : !data ? (
        <div role="status" aria-label="Đang tải doanh thu theo tuyến" className="h-36 animate-pulse rounded-[6px] bg-[#E8EEF8]/70" />
      ) : (() => {
        const totalRevenue = data.byTrip.totals.ticket_revenue;
        const names = new Map((data.trips?.items ?? []).map((trip) => [trip.trip_id, trip.name]));
        const rows = routeBreakdown(data.byTrip, names);
        if (rows.length === 0) {
          return (
            <div className="py-10 px-4 text-center">
              <p className="text-sm font-semibold text-[#263449]">Chưa có doanh thu vé theo tuyến trong kỳ này.</p>
              <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-[#3D4E66]">
                Khi có hóa đơn được thanh toán thành công, đóng góp theo từng tuyến trekking sẽ hiển thị tại đây.
              </p>
            </div>
          );
        }

        return (
          <>
            <ul className="grid gap-x-8 gap-y-4 md:grid-cols-2">
              {rows.map((route) => (
                <li key={route.label} className="min-w-0 space-y-1.5">
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="truncate font-semibold text-[#263449]" title={route.label}>{route.label}</span>
                    <span className="shrink-0 font-bold tabular-nums text-[#263449]">{formatMoney(route.amount)}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-[3px] bg-[#E8EEF8]">
                    <div
                      className={cn("h-full transition-all", route.other ? "bg-[#64748B]" : "bg-[#2458A6]")}
                      style={{ width: `${ratioPercent(route.amount, totalRevenue)}%` }}
                    />
                  </div>
                  <p className="text-xs tabular-nums text-[#3D4E66]">{percent(route.amount, totalRevenue)} tổng thu vé</p>
                </li>
              ))}
            </ul>
            <div className="mt-4 flex items-center justify-between border-t border-[#D8E2EF] pt-3 text-sm">
              <span className="font-medium text-[#3D4E66]">Tổng doanh thu vé</span>
              <span className="font-bold tabular-nums text-[#263449]">{formatMoney(totalRevenue)}</span>
            </div>
          </>
        );
      })()}
    </section>
  );
}
