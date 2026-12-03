"use client";

import { useRef, useState } from "react";
import {
  barHeightPercent, buildAnnualDonutSlices, buildChartScale, financeGroupNames, financeRankingLabel,
  formatMoney, formatVndCompact, parseVnd, ratioPercent, sumVnd,
} from "@/lib/admin-insights-ui";
import { cn } from "@/lib/utils";
import type { FinanceGroup, FinancePeriodRanking, FinanceYear } from "@/schemas/report";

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
          <div className={cn("overflow-x-auto pb-1", focusBlue)} tabIndex={0} role="region" aria-label={`Biểu đồ thu chi theo ${period}`}>
            <div className="pt-3" style={{ minWidth: Math.max(260, 80 + rows.length * 44) }}>
              <div className={cn("relative flex h-44 items-end border-b border-[#D8E2EF] pl-16 sm:pl-20", compact ? "gap-2" : "gap-4")}>
                {scale.ticks.map((tick) => (
                  <div key={tick.key} aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 border-t border-dashed border-[#D8E2EF]/90"
                    style={{ bottom: `${tick.bottomPercent}%` }}>
                    <span className="absolute -top-2.5 left-0 bg-white pr-2 text-xs tabular-nums text-[#3D4E66]">
                      {formatVndCompact(tick.value)}
                    </span>
                  </div>
                ))}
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
                      title={`${row.title} · Thu vé ${formatMoney(row.revenue)} · Chi ${formatMoney(row.expenses)}`}
                      className={cn(
                        "relative z-10 flex h-full min-w-0 flex-1 items-end justify-center rounded-t-[4px] pt-2 transition-colors",
                        compact ? "gap-1 px-1" : "gap-1.5 px-2",
                        focusBlue,
                        isActive ? "bg-[#E8EEF8]/75" : "hover:bg-[#F3F6FB]",
                      )}>
                      <span aria-hidden="true"
                        className={cn("rounded-t-[3px] bg-[#2458A6]", compact ? "w-3" : "w-4 sm:w-5")}
                        style={{ height: revHeight > 0 ? `${revHeight}%` : "2px", opacity: revHeight > 0 ? 1 : 0.25 }} />
                      <span aria-hidden="true"
                        className={cn("rounded-t-[3px] bg-[#735782]", compact ? "w-3" : "w-4 sm:w-5")}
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
  limit,
  selectedIndex,
  isRefreshing = false,
  isSingleYearAnnual = false,
  onSelectIndex,
}: {
  rankings: FinancePeriodRanking[];
  group: FinanceGroup;
  limit: number;
  selectedIndex: number | null;
  isRefreshing?: boolean;
  isSingleYearAnnual?: boolean;
  onSelectIndex: (index: number | null) => void;
}) {
  const [hoveredPeriod, setHoveredPeriod] = useState<number | null>(null);
  const periodButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const periodScale = buildChartScale(rankings.map((item) => item.total));
  const selectedRanking = selectedIndex !== null ? rankings[selectedIndex] ?? null : null;
  const readoutIndex = hoveredPeriod ?? selectedIndex;
  const readoutRanking = readoutIndex !== null ? rankings[readoutIndex] ?? null : null;

  function handleClearSelected() {
    const returnIndex = selectedIndex;
    onSelectIndex(null);
    if (returnIndex !== null) {
      requestAnimationFrame(() => {
        periodButtonRefs.current[returnIndex]?.focus({ preventScroll: true });
      });
    }
  }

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
    <div aria-busy={isRefreshing} className="min-w-0 space-y-5">
      <PeriodTotalsChart
        rankings={rankings}
        group={group}
        limit={limit}
        scale={periodScale}
        selectedIndex={selectedIndex}
        compact={selectedRanking !== null}
        onSelectIndex={onSelectIndex}
        onHoverIndex={setHoveredPeriod}
        readoutRanking={readoutRanking}
        registerBarRef={(index, element) => {
          periodButtonRefs.current[index] = element;
        }}
      />

      {selectedRanking && (
        <div className="min-w-0 border-t border-[#D8E2EF] pt-5">
          <PeriodRankingChart
            key={`${group}:${selectedIndex}:${selectedRanking.label}`}
            ranking={selectedRanking}
            group={group}
            limit={limit}
            onClear={handleClearSelected}
          />
        </div>
      )}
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
                      >
                        <title>{`${slice.label}: ${formatMoney(slice.amount)} (${slice.percentLabel})`}</title>
                      </circle>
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
                      title={`${slice.label}: ${formatMoney(slice.amount)} (${slice.percentLabel})`}
                      onClick={() => setActiveKey(slice.key)}
                      onFocus={() => setActiveKey(slice.key)}
                      onMouseEnter={() => setActiveKey(slice.key)}
                      className={cn(
                        "flex w-full items-start justify-between gap-2.5 rounded-[6px] border px-2.5 py-2 text-left text-xs transition-colors",
                        focusBlue,
                        isActive
                          ? "border-[#2458A6] bg-[#E8EEF8]/75"
                          : "border-[#E8EEF8] bg-white hover:bg-[#F3F6FB]",
                      )}
                    >
                      <span className="flex min-w-0 items-start gap-2">
                        <span
                          aria-hidden="true"
                          className="mt-1 size-3 shrink-0 rounded-[2px]"
                          style={{ backgroundColor: slice.color }}
                        />
                        <span className="min-w-0 wrap-anywhere font-semibold text-[#263449]">
                          {slice.label}
                        </span>
                      </span>
                      <span className="shrink-0 text-right tabular-nums">
                        <span className="block font-bold text-[#263449]">{slice.percentLabel}</span>
                        <span className="block text-[#3D4E66]">{formatMoney(slice.amount)}</span>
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

function PeriodTotalsChart({
  rankings,
  group,
  limit,
  scale,
  selectedIndex,
  compact,
  onSelectIndex,
  onHoverIndex,
  readoutRanking,
  registerBarRef,
}: {
  rankings: FinancePeriodRanking[];
  group: FinanceGroup;
  limit: number;
  scale: ReturnType<typeof buildChartScale>;
  selectedIndex: number | null;
  compact: boolean;
  onSelectIndex: (index: number | null) => void;
  onHoverIndex: (index: number | null) => void;
  readoutRanking: FinancePeriodRanking | null;
  registerBarRef: (index: number, element: HTMLButtonElement | null) => void;
}) {
  const minChartWidth = rankings.length > 6 ? Math.max(360, rankings.length * 44) : undefined;
  const densePeriods = rankings.length > 6;
  const mediumPeriods = rankings.length > 4 && rankings.length <= 6;

  return (
    <div className="min-w-0">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-[#263449]">Tổng tiền vé theo kỳ</h3>
          <p className="mt-0.5 text-xs text-[#3D4E66]">
            Đơn vị: VND · Bấm hoặc nhấn Enter/Space trên một cột kỳ để{" "}
            {compact ? "chuyển hoặc bỏ chọn" : "mở chi tiết"}{" "}
            Top {limit} {financeGroupNames[group]}.
          </p>
        </div>
      </div>

      {rankings.length === 0 ? (
        <p className="border-y border-[#E8EEF8] py-10 text-center text-sm text-[#3D4E66]">Không có kỳ dữ liệu để hiển thị.</p>
      ) : (
        <>
          <div role="region" aria-label="Biểu đồ tổng tiền vé theo kỳ" className="overflow-x-auto pb-1">
            <div className="pt-8" style={minChartWidth ? { minWidth: minChartWidth } : undefined}>
              <div className="relative flex h-44 items-end gap-1.5 border-b border-[#D8E2EF] pl-14 sm:gap-2 sm:pl-16">
                {scale.ticks.map((tick) => (
                  <div key={tick.key} aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 border-t border-dashed border-[#D8E2EF]/90"
                    style={{ bottom: `${tick.bottomPercent}%` }}>
                    <span className="absolute -top-2.5 left-0 bg-white pr-2 text-xs tabular-nums text-[#3D4E66]">
                      {formatVndCompact(tick.value)}
                    </span>
                  </div>
                ))}
                {rankings.map((ranking, index) => {
                  const isSelected = selectedIndex === index;
                  const isHighlighted = readoutRanking?.label === ranking.label;
                  const amount = parseVnd(ranking.total);
                  const height = barHeightPercent(amount, scale.max);
                  const labelBottom = height > 0 ? `${height}%` : "2px";
                  const showBarLabel = !densePeriods || isSelected || isHighlighted;
                  return (
                    <div key={`${index}-${ranking.label}`} className="relative z-10 flex h-full min-w-[32px] flex-1 items-end justify-center sm:min-w-[38px]">
                      <button
                        ref={(element) => registerBarRef(index, element)}
                        type="button"
                        aria-pressed={isSelected}
                        aria-label={`${ranking.label}: ${formatMoney(ranking.total)}`}
                        title={`${ranking.label}: ${formatMoney(ranking.total)}`}
                        onClick={() => onSelectIndex(isSelected ? null : index)}
                        onFocus={() => onHoverIndex(index)}
                        onBlur={() => onHoverIndex(null)}
                        onMouseEnter={() => onHoverIndex(index)}
                        onMouseLeave={() => onHoverIndex(null)}
                        className={cn(
                          "group relative flex h-full w-full flex-col items-center justify-end rounded-t-[4px] px-1 pt-2 transition-colors",
                          focusBlue,
                          isSelected ? "bg-[#E8EEF8]/85" : "hover:bg-[#F3F6FB]",
                        )}>
                        <span
                          aria-hidden="true"
                          style={{ bottom: `calc(${labelBottom} + 6px)` }}
                          className={cn(
                            "pointer-events-none absolute left-1/2 -translate-x-1/2 whitespace-nowrap text-xs tabular-nums",
                            isSelected ? "font-bold text-[#1A4280]" : "font-medium text-[#3D4E66]",
                            showBarLabel
                              ? mediumPeriods && !isSelected && !isHighlighted
                                ? "hidden sm:block"
                                : "block"
                              : "hidden",
                          )}
                        >
                          {formatVndCompact(ranking.total)}
                        </span>
                        <span aria-hidden="true"
                          className={cn(
                            "w-full max-w-[36px] rounded-t-[3px] transition-all",
                            amount > ZERO
                              ? isSelected
                                ? "bg-[#1A4280] ring-2 ring-[#FEBB02] ring-offset-1"
                                : selectedIndex !== null
                                  ? "bg-[#2458A6]/55 group-hover:bg-[#2458A6]"
                                  : "bg-[#2458A6] group-hover:bg-[#1A4280]"
                              : isSelected
                                ? "bg-[#8A5A00] ring-1 ring-[#FEBB02]"
                                : "bg-[#D8E2EF]",
                          )}
                          style={{ height: height > 0 ? `${height}%` : "2px" }}
                        />
                      </button>
                    </div>
                  );
                })}
              </div>
              <div aria-hidden="true" className="flex gap-1.5 pl-14 pt-2 text-xs sm:gap-2 sm:pl-16">
                {rankings.map((ranking, index) => {
                  const isSelected = selectedIndex === index;
                  return (
                    <span key={`${index}-${ranking.label}`}
                      className={cn(
                        "min-w-[32px] flex-1 truncate text-center leading-tight sm:min-w-[38px]",
                        isSelected
                          ? "border-b-2 border-[#FEBB02] pb-0.5 font-bold text-[#2458A6]"
                          : "font-medium text-[#3D4E66]",
                      )}>
                      {ranking.label}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>

          <p aria-live="polite" className="mt-3 min-h-5 border-t border-[#E8EEF8] pt-2.5 text-xs text-[#263449]">
            {readoutRanking ? (
              <>
                <span className="font-semibold">{readoutRanking.label}:</span>{" "}
                <strong className="tabular-nums text-[#2458A6]">{formatMoney(readoutRanking.total)}</strong>
              </>
            ) : (
              <span className="text-[#3D4E66]">
                {scale.max === ZERO ? "Tất cả các kỳ đang lọc hiện có doanh thu 0 ₫." : "Di chuột hoặc focus vào một cột kỳ để xem số tiền chính xác."}
              </span>
            )}
          </p>

          <div className="sr-only">
            <table>
              <caption>Tổng tiền vé theo kỳ</caption>
              <tbody>
                {rankings.map((ranking, index) => (
                  <tr key={`${index}-${ranking.label}`}>
                    <th>{ranking.label}</th>
                    <td>{formatMoney(ranking.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function PeriodRankingChart({
  ranking,
  group,
  limit,
  onClear,
}: {
  ranking: FinancePeriodRanking;
  group: FinanceGroup;
  limit: number;
  onClear: () => void;
}) {
  const [activeId, setActiveId] = useState<number | null>(null);

  const unit = financeGroupNames[group];
  const totalAmount = parseVnd(ranking.total);
  const otherAmount = parseVnd(ranking.other_amount);
  const topSum = sumVnd(ranking.items.map((item) => item.amount));
  const scale = buildChartScale(ranking.items.map((item) => item.amount));
  const activeIndex = Math.max(0, ranking.items.findIndex((item) => item.id === activeId));
  const activeItem = ranking.items[activeIndex];

  return (
    <div aria-live="polite" className="min-w-0">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-[#263449]">
            Top {limit} {unit} · <span className="text-[#2458A6]">{ranking.label}</span>
          </h3>
          <p className="mt-0.5 text-xs text-[#3D4E66]">
            Tổng doanh thu kỳ: <strong className="tabular-nums text-[#263449]">{formatMoney(ranking.total)}</strong>
            {ranking.items.length > 0 && ` · Hiển thị ${ranking.items.length} ${unit}`}
            {" · "}Đơn vị: VND
          </p>
        </div>
        <button type="button" onClick={onClear}
          className={cn(
            "inline-flex min-h-9 shrink-0 items-center rounded-[5px] border border-[#D8E2EF] bg-white px-2.5 text-xs font-semibold text-[#263449] hover:bg-[#E8EEF8]",
            focusBlue,
          )}>
          Bỏ chọn kỳ
        </button>
      </div>

      {otherAmount > ZERO && (
        <div className="mb-3 border-b border-[#E8EEF8] pb-2.5 text-xs text-[#263449]">
          <p>
            Top {ranking.items.length} {unit}: <strong className="tabular-nums">{formatMoney(topSum)}</strong>
            {" · "}Các {unit} còn lại (ngoài Top {limit}): <strong className="tabular-nums text-[#8A5A00]">{formatMoney(ranking.other_amount)}</strong>
          </p>
        </div>
      )}

      {totalAmount === ZERO || ranking.items.length === 0 ? (
        <p className="border-y border-[#E8EEF8] py-10 text-center text-sm text-[#3D4E66]">
          Chưa có doanh thu vé phát sinh trong {ranking.label.toLowerCase()}.
        </p>
      ) : (
        <>
          <div className="overflow-x-auto pb-2">
            <ul role="list" aria-label={`Biểu đồ Top ${unit} ${ranking.label}`}
              className="relative flex w-full gap-1 pt-7 pl-12"
              style={{ minWidth: 48 + ranking.items.length * 42 }}>
              <li aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-7 h-36 border-b border-[#D8E2EF]">
                {scale.ticks.map(tick => (
                  <div key={tick.key} className="absolute inset-x-0 border-t border-dashed border-[#D8E2EF]"
                    style={{ bottom: `${tick.bottomPercent}%` }}>
                    <span className="absolute -top-2.5 left-0 bg-white pr-1 text-xs tabular-nums text-[#3D4E66]">
                      {formatVndCompact(tick.value)}
                    </span>
                  </div>
                ))}
              </li>
              {ranking.items.map((item, rankIndex) => {
                const name = financeRankingLabel(group, item);
                const isInspected = activeItem?.id === item.id;
                const height = barHeightPercent(item.amount, scale.max);
                return (
                  <li key={item.id} className="relative min-w-0 flex-1">
                    <button
                      type="button"
                      aria-pressed={isInspected}
                      aria-label={`Hạng ${rankIndex + 1} · ${name}: ${formatMoney(item.amount)}`}
                      title={`#${rankIndex + 1} ${name}: ${formatMoney(item.amount)}`}
                      onClick={() => setActiveId(item.id)}
                      onFocus={() => setActiveId(item.id)}
                      onMouseEnter={() => setActiveId(item.id)}
                      className={cn(
                        "flex w-full max-w-full flex-col items-center rounded-[4px] text-center text-xs",
                        focusBlue,
                        isInspected ? "bg-[#E8EEF8]/75 text-[#1A4280]" : "text-[#3D4E66] hover:bg-[#F3F6FB]",
                      )}
                    >
                      <span aria-hidden="true" className="relative flex h-36 w-full items-end justify-center">
                        <span className="absolute whitespace-nowrap text-[10px] font-semibold tabular-nums"
                          style={{ bottom: `calc(${height}% + 4px)` }}>{formatVndCompact(item.amount)}</span>
                        <span className={cn("w-7 rounded-t-[3px]", isInspected ? "bg-[#1A4280]" : "bg-[#4F7BC0]")}
                          style={{ height: `${height}%`, minHeight: "1px" }} />
                      </span>
                      <span className="pt-2 font-semibold">#{rankIndex + 1}</span>
                      <span className="mb-1 line-clamp-2 w-full wrap-anywhere px-1 leading-tight">{name}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {activeItem && (
            <p aria-live="polite" className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1 border-t border-[#E8EEF8] pt-2.5 text-xs text-[#263449]">
              <span className="font-semibold text-[#2458A6]">Hạng #{activeIndex + 1}:</span>
              <span className="font-semibold">{financeRankingLabel(group, activeItem)}</span>
              <span className="font-bold tabular-nums">{formatMoney(activeItem.amount)}</span>
              <span className="text-[#3D4E66]">
                ({ratioPercent(activeItem.amount, ranking.total).toLocaleString("vi-VN")}% doanh thu {ranking.label})
              </span>
            </p>
          )}

          <div className="sr-only">
            <table>
              <caption>Top {limit} {unit} {ranking.label}</caption>
              <tbody>
                {ranking.items.map((item, index) => (
                  <tr key={item.id}>
                    <th>#{index + 1} {financeRankingLabel(group, item)}</th>
                    <td>{formatMoney(item.amount)}</td>
                  </tr>
                ))}
                {otherAmount > ZERO && (
                  <tr>
                    <th>Các {unit} còn lại</th>
                    <td>{formatMoney(ranking.other_amount)}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
