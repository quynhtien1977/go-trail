"use client";

import { useState } from "react";
import {
  barHeightPercent, buildAnnualDonutSlices, buildChartScale, financeGroupNames, financeRankingLabel,
  formatMoney, parseVnd,
} from "@/lib/admin-insights-ui";
import { cn } from "@/lib/utils";
import type { FinanceGroup, FinancePeriodRanking, FinanceYear } from "@/schemas/report";
import { MoneyChartGrid } from "./money-chart-grid";

const ZERO = BigInt(0);
const focusBlue = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2458A6]";

export type FinanceComparisonRow = Pick<FinanceYear, "revenue" | "expenses" | "balance"> & { label: string; title: string };

export function FinanceComparisonChart({ rows, period }: { rows: FinanceComparisonRow[]; period: "năm" | "quý" | "tháng" }) {
  const scale = buildChartScale(rows.flatMap((row) => [row.revenue, row.expenses]));
  const [inspectedPeriod, setInspectedPeriod] = useState<string | null>(null);
  const active = rows.find((row) => row.title === inspectedPeriod) ?? rows.at(-1);
  const activeNegative = active ? parseVnd(active.balance) < ZERO : false;
  const compact = rows.length > 4;

  return (
    <div className="min-w-0">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-[#263449]">Thu vé và chi ghi nhận</h3>
          <p className="text-xs text-[#3D4E66]">So sánh tổng thu vé và tổng chi theo {period} · Đơn vị VND</p>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-[#3D4E66]">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="size-3 rounded-[2px] bg-[#2458A6]" /> Thu vé
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="size-3 rounded-[2px] bg-[#735782]" /> Chi ghi nhận
          </span>
        </div>
      </div>

      {scale.max === ZERO ? (
        <p className="border-y border-[#E8EEF8] py-10 text-center text-sm text-[#3D4E66]">
          Chưa ghi nhận thu vé hoặc chi phí trong kỳ.
        </p>
      ) : (
        <>
          {compact && <p className="mb-2 text-xs text-[#3D4E66] min-[1440px]:hidden">Cuộn ngang biểu đồ để xem đủ 12 tháng.</p>}
          <div className={cn("@container overflow-x-auto pb-1", focusBlue)} tabIndex={0} role="region" aria-label={`Biểu đồ thu chi theo ${period}`}>
            <div className="pt-3" style={{ minWidth: Math.max(260, 80 + rows.length * 44) }}>
              <div className={cn("relative flex h-44 items-end pl-16 sm:pl-20", compact ? "gap-2" : "gap-4")}>
                <MoneyChartGrid ticks={scale.ticks} />
                {rows.map((row) => {
                  const revHeight = barHeightPercent(row.revenue, scale.max);
                  const expHeight = barHeightPercent(row.expenses, scale.max);
                  const isActive = active?.title === row.title;
                  return (
                    <button key={row.title} type="button"
                      onClick={() => setInspectedPeriod(row.title)}
                      onFocus={() => setInspectedPeriod(row.title)}
                      onMouseEnter={() => setInspectedPeriod(row.title)}
                      aria-pressed={isActive}
                      aria-label={`${row.title}: Thu vé ${formatMoney(row.revenue)}, Chi ghi nhận ${formatMoney(row.expenses)}, Thu trừ chi ${formatMoney(row.balance)}`}
                      className={cn(
                        "relative z-10 flex h-full min-w-0 flex-1 items-end justify-center rounded-t-[4px] transition-colors",
                        compact ? "gap-1 px-1" : "gap-1.5 px-2",
                        focusBlue,
                        isActive ? "bg-[#E8EEF8]/75" : "hover:bg-[#F3F6FB]",
                      )}>
                      <span aria-hidden="true"
                        className={cn("min-h-px rounded-t-[3px] bg-[#2458A6]", compact ? "w-3" : "w-4 sm:w-5")}
                        style={{ height: revHeight > 0 ? `${revHeight}%` : "2px", opacity: revHeight > 0 ? 1 : 0.25 }} />
                      <span aria-hidden="true"
                        className={cn("min-h-px rounded-t-[3px] bg-[#735782]", compact ? "w-3" : "w-4 sm:w-5")}
                        style={{ height: expHeight > 0 ? `${expHeight}%` : "2px", opacity: expHeight > 0 ? 1 : 0.25 }} />
                    </button>
                  );
                })}
              </div>
              <div aria-hidden="true" className={cn("flex pl-16 pt-2 text-xs font-semibold sm:pl-20", compact ? "gap-2" : "gap-4")}>
                {rows.map((row) => (
                  <span key={row.title} className={cn("min-w-0 flex-1 text-center tabular-nums",
                    active?.title === row.title ? "text-[#2458A6]" : "text-[#3D4E66]")}>
                    {row.label}
                  </span>
                ))}
              </div>
            </div>
          </div>
          {active && (
            <p aria-live="polite" className="mt-3 flex flex-wrap gap-x-3 gap-y-1 border-t border-[#E8EEF8] pt-2.5 text-xs text-[#263449]">
              <span className="font-bold">{active.title}</span>
              <span>Thu vé <strong className="tabular-nums text-[#2458A6]">{formatMoney(active.revenue)}</strong></span>
              <span>Chi ghi nhận <strong className="tabular-nums text-[#735782]">{formatMoney(active.expenses)}</strong></span>
              <span>
                Thu − chi{" "}
                <strong className={cn("tabular-nums", activeNegative ? "text-[#C62828]" : "text-[#263449]")}>
                  {formatMoney(active.balance)}
                </strong>
              </span>
            </p>
          )}
        </>
      )}
    </div>
  );
}

export function FinancePeriodCharts({
  rankings,
  group,
  isRefreshing = false,
  isSingleYearAnnual = false,
}: {
  rankings: FinancePeriodRanking[];
  group: FinanceGroup;
  isRefreshing?: boolean;
  isSingleYearAnnual?: boolean;
}) {
  if (isSingleYearAnnual && rankings[0]) {
    return (
      <div aria-busy={isRefreshing} className="min-w-0 space-y-5">
        <AnnualRevenueDonutChart
          key={`${group}:${rankings[0].label}`}
          ranking={rankings[0]}
          group={group}
        />
      </div>
    );
  }

  return (
    <div aria-busy={isRefreshing} className="min-w-0">
      <PeriodRankChart rankings={rankings} group={group} />
    </div>
  );
}

function AnnualRevenueDonutChart({
  ranking,
  group,
}: {
  ranking: FinancePeriodRanking;
  group: FinanceGroup;
}) {
  const model = buildAnnualDonutSlices(ranking, group);
  const unit = financeGroupNames[group];
  const [activeKey, setActiveKey] = useState<string | null>(() => model.slices[0]?.key ?? null);
  const resolvedKey = model.slices.some((slice) => slice.key === activeKey)
    ? activeKey
    : model.slices[0]?.key ?? null;
  const activeSlice = model.slices.find((slice) => slice.key === resolvedKey) ?? model.slices[0] ?? null;

  const radius = 82;
  const circumference = 2 * Math.PI * radius;

  const segments = model.slices.reduce<
    Array<{ slice: (typeof model.slices)[number]; drawnLength: number; offset: number; nextOffset: number }>
  >((acc, slice) => {
    const rawLength = slice.share * circumference;
    const gap = model.slices.length > 1 ? Math.min(1.5, rawLength * 0.15) : 0;
    const drawnLength = rawLength - gap;
    const offset = acc.length > 0 ? acc[acc.length - 1].nextOffset : 0;
    acc.push({ slice, drawnLength, offset, nextOffset: offset + rawLength });
    return acc;
  }, []);

  return (
    <div className="min-w-0">
      <div className="mb-3">
        <h3 className="text-sm font-bold text-[#263449]">
          Tỷ trọng tiền vé theo {unit} · Năm {model.label}
        </h3>
        <p className="mt-0.5 text-xs text-[#3D4E66]" aria-live="polite">
          {ranking.items.length > 0 && `Hiển thị ${ranking.items.length} ${unit} · `}
          Tỷ lệ tính trên tổng tiền vé cả năm.
        </p>
      </div>

      {model.slices.length === 0 ? (
        <p className="border-y border-[#E8EEF8] py-10 text-center text-sm text-[#3D4E66]">
          Chưa có doanh thu vé phát sinh trong {model.label ? `năm ${model.label}` : "năm này"}.
        </p>
      ) : (
        <div role="region" aria-label={`Biểu đồ tỷ trọng tiền vé theo ${unit} năm ${model.label}`} className="space-y-4">
          <div className="flex flex-col items-center gap-5 xl:flex-row xl:items-start">
            <div className="relative size-52 shrink-0">
              <svg
                viewBox="0 0 220 220"
                role="img"
                aria-label={`Tỷ trọng tiền vé theo ${unit} năm ${model.label}, tổng ${formatMoney(model.total)}`}
                className="size-full"
              >
                <circle
                  cx="110"
                  cy="110"
                  r={radius}
                  fill="none"
                  stroke="#E8EEF8"
                  strokeWidth="24"
                />
                <g transform="rotate(-90 110 110)">
                  {segments.map(({ slice, drawnLength, offset }) => {
                    const isActive = activeSlice?.key === slice.key;
                    return (
                      <circle
                        key={slice.key}
                        cx="110"
                        cy="110"
                        r={radius}
                        fill="none"
                        stroke={slice.color}
                        strokeWidth={isActive ? 28 : 24}
                        strokeDasharray={`${drawnLength} ${circumference}`}
                        strokeDashoffset={-offset}
                        opacity={activeSlice && !isActive ? 0.68 : 1}
                        className="cursor-pointer transition-all"
                        onClick={() => setActiveKey(slice.key)}
                        onMouseEnter={() => setActiveKey(slice.key)}
                      />
                    );
                  })}
                </g>
              </svg>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
                <span className="text-xs font-medium text-[#3D4E66]">Tổng cả năm</span>
                <span className="mt-0.5 text-xs font-bold tabular-nums text-[#1A4280]">
                  {formatMoney(model.total)}
                </span>
              </div>
            </div>

            <ul aria-label={`Chú giải tỷ trọng tiền vé theo ${unit}`}
              className="max-h-80 w-full min-w-0 flex-1 space-y-1 overflow-y-auto overscroll-contain p-1">
              {model.slices.map((slice) => {
                const isActive = activeSlice?.key === slice.key;
                return (
                  <li key={slice.key}>
                    <button
                      type="button"
                      aria-pressed={isActive}
                      aria-label={`${slice.label}: ${formatMoney(slice.amount)}, ${slice.percentLabel}`}
                      onClick={() => setActiveKey(slice.key)}
                      onFocus={() => setActiveKey(slice.key)}
                      onMouseEnter={() => setActiveKey(slice.key)}
                      className={cn(
                        "flex w-full items-start gap-2 rounded-[6px] border px-2.5 py-2 text-left text-xs transition-colors",
                        focusBlue,
                        isActive
                          ? "border-[#2458A6] bg-[#E8EEF8]/75"
                          : "border-[#E8EEF8] bg-white hover:bg-[#F3F6FB]",
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className="mt-0.5 size-3 shrink-0 rounded-[2px]"
                        style={{ backgroundColor: slice.color }}
                      />
                      <span className="min-w-0 wrap-anywhere font-semibold text-[#263449]">
                        {slice.label}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {activeSlice && (
            <p aria-live="polite" className="flex flex-wrap items-baseline gap-x-2 gap-y-1 border-t border-[#E8EEF8] pt-2.5 text-xs text-[#263449]">
              <span className="font-semibold text-[#2458A6]">{activeSlice.label}:</span>
              <span className="font-bold tabular-nums">{formatMoney(activeSlice.amount)}</span>
              <span className="font-semibold tabular-nums text-[#3D4E66]">({activeSlice.percentLabel} doanh thu năm {model.label})</span>
            </p>
          )}

          <div className="sr-only">
            <table>
              <caption>Tỷ trọng tiền vé theo {unit} năm {model.label}</caption>
              <tbody>
                {model.slices.map((slice) => (
                  <tr key={slice.key}>
                    <th>{slice.label}</th>
                    <td>{formatMoney(slice.amount)}</td>
                    <td>{slice.percentLabel}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th>Tổng cộng</th>
                  <td>{formatMoney(model.total)}</td>
                  <td>100%</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

const rankingColors = ["#2458A6", "#14796D", "#7753A5", "#A65D13", "#A3496D"] as const;

function PeriodRankChart({ rankings, group }: { rankings: FinancePeriodRanking[]; group: FinanceGroup }) {
  const unit = financeGroupNames[group];
  const periods = rankings.map(({ label, items }) => ({
    label,
    items: items.slice(0, rankingColors.length).map((item, rank) => ({
      ...item, name: financeRankingLabel(group, item), color: rankingColors[rank],
    })),
  }));
  const periodsWithSales = periods.filter(period => period.items.length > 0);
  const scale = buildChartScale(periodsWithSales.flatMap(period => period.items.map(item => item.amount)));
  const scrolls = periods.length > 4;

  if (periods.length === 0) {
    return (
      <p className="border-y border-[#E8EEF8] py-10 text-center text-sm text-[#3D4E66]">
        Không có kỳ dữ liệu để hiển thị.
      </p>
    );
  }

  return (
    <div className="@container min-w-0 space-y-3">
      <div>
        <h3 className="text-sm font-bold text-[#263449]">Top {rankingColors.length} {unit} theo kỳ</h3>
        <p className="mt-0.5 text-xs text-[#3D4E66]">Xếp theo tiền vé trong từng kỳ · Đơn vị VND</p>
      </div>
      <div role="region" aria-label="Biểu đồ Top 5 theo kỳ" tabIndex={scrolls ? 0 : undefined}
        className={cn(
          "min-w-0 overflow-x-auto pb-1 [--fare-plot-height:11rem] lg:[--fare-plot-height:clamp(18rem,40vh,26rem)]",
          focusBlue,
        )}>
        <div className="pt-8" style={scrolls ? { minWidth: 64 + periods.length * 70 } : undefined}>
          <div className="relative pl-14 @sm:pl-16">
            <MoneyChartGrid ticks={scale.ticks} className="h-(--fare-plot-height)" />
            <div className="relative flex gap-2 @sm:gap-3">
              {periods.map(({ label, items }, periodIndex) => (
                <div key={label} role="group" aria-label={label} data-period-slot={label} className="min-w-0 flex-1">
                  <div className="flex h-(--fare-plot-height) items-end justify-center gap-px px-0.5">
                    {items.length === 0 && <span className="mb-1 text-xs tabular-nums text-[#3D4E66]">0 ₫</span>}
                    {items.map(item => {
                      const height = barHeightPercent(item.amount, scale.max);
                      const amount = formatMoney(item.amount);
                      return (
                        <div key={item.id} role="img" tabIndex={0} aria-label={`${item.name}: ${amount}`}
                          className="group relative flex h-full min-w-0 max-w-5 flex-1 items-end justify-center rounded-t-[3px] hover:z-10 focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#2458A6]">
                          <span data-chart-bar aria-hidden="true" className="min-h-px w-full rounded-t-[3px]"
                            style={{ height: `${height}%`, backgroundColor: item.color }} />
                          <span data-chart-amount aria-hidden="true"
                            className={cn(
                              "pointer-events-none absolute hidden whitespace-nowrap rounded-[3px] bg-[#E8EEF8] px-1 text-xs font-bold tabular-nums text-[#263449] group-hover:block group-focus-visible:block",
                              periodIndex === 0 ? "left-0" : periodIndex === periods.length - 1 ? "right-0" : "left-1/2 -translate-x-1/2",
                            )}
                            style={{ bottom: `calc(${height}% + 4px)` }}>
                            {amount}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  <p aria-hidden="true" className="mt-1 text-center text-xs font-semibold text-[#3D4E66]">
                    <span className="hidden @xs:inline">{label}</span>
                    <span className="@xs:hidden">{label.replace(/^Quý /, "Q").replace(/^Tháng /, "T")}</span>
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      {periodsWithSales.length > 0 ? (
        <div className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-[#D8E2EF] pt-2.5 @xl:grid-cols-4">
          {periodsWithSales.map(({ label, items }) => (
            <div key={label} className="min-w-0">
              <h4 className="mb-1.5 text-xs font-bold text-[#263449]">{label}</h4>
              <ul role="list" aria-label={`Chú giải ${unit} ${label}`} className="space-y-1">
                {items.map(item => (
                  <li key={item.id} className="flex min-w-0 items-start gap-1.5 text-xs text-[#263449]">
                    <span data-chart-key aria-hidden="true" className="mt-0.5 size-2.5 shrink-0 rounded-[2px]" style={{ backgroundColor: item.color }} />
                    <span className="min-w-0 wrap-anywhere">{item.name}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : (
        <p className="border-t border-[#D8E2EF] pt-2.5 text-xs text-[#3D4E66]">Chưa có doanh thu vé trong các kỳ đang xem.</p>
      )}
    </div>
  );
}
