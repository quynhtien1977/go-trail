"use client";

import { Pagination } from "@/components/ui/pagination";

import { useId, useState, type ReactNode } from "react";
import { Notice, buttonOutline } from "@/components/accounts/ui-parts";
import { useLoad } from "@/components/accounts/use-load";
import { filterControlClass, filterGridClass } from "@/components/ui/filter-toolbar";
import {
  FINANCE_TOP_OPTIONS, dashboardClient, financeWindowLabel, formatMoney, formatStatisticsTripName,
  isUnauthorizedLoad, nextFinanceLimit, parseVnd, sumVnd, vietnamDate, watchUnauthorized,
} from "@/lib/admin-insights-ui";
import { formatVietnamTimestamp } from "@/lib/vietnam-time";
import { cn } from "@/lib/utils";
import type { FinanceGroup, FinanceMonth, FinancePeriod, FinanceReport, FinanceYear } from "@/schemas/report";
import { FinanceActivitySection } from "./finance-activity";
import { FinanceComparisonChart, FinancePeriodCharts, type FinanceComparisonRow } from "./finance-charts";
import { StaffFeeSummary } from "./staff-fee-summary";

const ZERO = BigInt(0);
const groupLabels = { trip: "Tuyến trekking", departure: "Chuyến khởi hành", staff: "Nhân viên phụ trách", customer: "Khách hàng" } satisfies Record<FinanceGroup, string>;
const fareMoneyCell = "whitespace-nowrap px-1.5 py-2.5 text-right tabular-nums sm:px-2 lg:px-1.5 2xl:px-3";
const headingRow = "border-b border-[#163669] bg-[#1A4280] text-xs font-semibold text-white";
const focusBlue = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2458A6]";

const moneyCell = "whitespace-nowrap px-3 py-2.5 text-right tabular-nums";
const quarterAmount = new Intl.NumberFormat("vi-VN");

function tableHeading(group: FinanceGroup, limit: number): string {
  if (group === "trip") return `Top ${limit} tuyến`;
  if (group === "departure") return `Top ${limit} chuyến`;
  return groupLabels[group];
}

export function FinanceReportView({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [latestYear] = useState(() => Number(vietnamDate(new Date()).slice(0, 4)));
  const [query, setQuery] = useState({
    year: latestYear as number | "all", group: "trip" as FinanceGroup, period: "quarter" as FinancePeriod,
    startMonth: 1, months: 3, page: 1, limit: 10,
  });
  const [showMoreUsed, setShowMoreUsed] = useState(false);
  const load = useLoad<FinanceReport>(JSON.stringify(query), signal =>
    watchUnauthorized(dashboardClient.finance(query, signal), signal, onUnauthorized));
  const state = load.state;
  const [retainedReport, setRetainedReport] = useState<FinanceReport | null>(null);
  if (state.phase === "ready" && retainedReport !== state.data) {
    setRetainedReport(state.data);
  } else if (state.phase === "error" && retainedReport !== null) {
    setRetainedReport(null);
  }
  if (isUnauthorizedLoad(state)) return null;
  const report = state.phase === "ready"
    ? state.data
    : state.phase === "loading"
      ? retainedReport
      : null;
  const isInitialLoading = state.phase === "loading" && report === null;
  const isRefreshing = state.phase === "loading" && report !== null;
  const limitOptions = FINANCE_TOP_OPTIONS.includes(query.limit as (typeof FINANCE_TOP_OPTIONS)[number])
    ? [...FINANCE_TOP_OPTIONS]
    : [...FINANCE_TOP_OPTIONS, query.limit];
  const nextLimit = nextFinanceLimit(query.limit);

  function apply(change: Partial<typeof query>) {
    if (!("page" in change)) setShowMoreUsed(false);
    setQuery(previous => ({ ...previous, page: 1, ...change }));
  }

  return (
    <div className="space-y-6">
      {report && <FinanceComparison rows={report.annual} monthly={report.monthly} />}
      <section aria-labelledby="fare-heading" aria-busy={isRefreshing} className="min-w-0 space-y-5 rounded-[8px] border border-[#D8E2EF] bg-white p-4 sm:p-5">
        <div>
          <h2 id="fare-heading" className="text-base font-bold text-[#263449]">Tiền vé theo kỳ</h2>
          <p className="mt-1 text-sm text-[#3D4E66]">
            Tính theo lần thanh toán thành công đầu tiên, giờ Việt Nam. Tiền thực nhận và khoản chờ đối soát xem ở phần Hoạt động nghiệp vụ bên dưới.
          </p>
        </div>
        <div className={cn(filterGridClass, "bg-[#F3F6FB]/75")}>
          <ReportSelect label="Năm" value={query.year} onChange={value => apply({ year: value === "all" ? "all" : Number(value) })}>
            {[latestYear, latestYear - 1, latestYear - 2].map(year => <option key={year} value={year}>{year}</option>)}
            <option value="all">Tất cả 3 năm</option>
          </ReportSelect>
          <ReportSelect label="Xem theo" value={query.group} onChange={value => apply({ group: value as FinanceGroup })}>
            {Object.entries(groupLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </ReportSelect>
          <ReportSelect label="Hiển thị" value={query.limit} onChange={value => apply({ limit: Number(value) })}>
            {limitOptions.map(option => <option key={option} value={option}>Top {option}</option>)}
          </ReportSelect>
          {query.year !== "all" && <ReportSelect label="Kỳ báo cáo" value={query.period} onChange={value => apply({ period: value as FinancePeriod })}>
            <option value="quarter">Theo quý</option>
            <option value="year">Cả năm</option>
            <option value="month">Theo tháng</option>
          </ReportSelect>}
          {query.year !== "all" && query.period === "month" && <>
            <ReportSelect label="Số tháng" value={query.months} onChange={value => {
              const months = Number(value);
              apply({ months, startMonth: Math.min(query.startMonth, 13 - months) });
            }}>
              {[3, 6, 9, 12].map(count => <option key={count} value={count}>{count} tháng</option>)}
            </ReportSelect>
            <ReportSelect label="Từ tháng" value={query.startMonth} onChange={value => apply({ startMonth: Number(value) })}>
              {Array.from({ length: 13 - query.months }, (_, index) => index + 1)
                .map(month => <option key={month} value={month}>Tháng {month}</option>)}
            </ReportSelect>
          </>}
        </div>
        {isInitialLoading && <p role="status" className="py-6 text-sm text-[#3D4E66]">Đang tải số liệu…</p>}
        {isRefreshing && <p role="status" className="text-xs font-medium text-[#2458A6]">Đang cập nhật số liệu…</p>}
        {state.phase === "error" && <Notice tone="danger" title="Không tải được thống kê"
          action={<button type="button" className={buttonOutline} onClick={load.reload}>Thử lại</button>} />}
        {report && (
          <div className="grid min-w-0 grid-cols-1 gap-5 border-t border-[#D8E2EF] pt-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-start xl:grid-cols-[minmax(0,1.18fr)_minmax(0,1fr)]">
            <div className="min-w-0">
              <FareTable report={report} onPage={page => apply({ page })} />
              {(report.can_load_more || showMoreUsed) && (
                <button
                  type="button"
                  className={cn(buttonOutline, "mt-4 aria-disabled:cursor-default aria-disabled:opacity-60")}
                  aria-disabled={isRefreshing || !report.can_load_more || nextLimit === null}
                  onClick={() => {
                    if (isRefreshing || !report.can_load_more || nextLimit === null) return;
                    apply({ limit: nextLimit });
                    setShowMoreUsed(true);
                  }}
                >
                  {report.can_load_more && nextLimit !== null ? `Xem thêm · Top ${nextLimit}` : `Đang xem Top ${report.limit}`}
                </button>
              )}
            </div>
            <div className="min-w-0 border-t border-[#D8E2EF] pt-5 lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0">
              <FinancePeriodCharts
                rankings={report.period_rankings}
                group={report.group_by}
                isRefreshing={isRefreshing}
                isSingleYearAnnual={report.year !== null && report.period === "year"}
              />
            </div>
          </div>
        )}
      </section>
      {report && <FinanceActivitySection activity={report.activity} periodLabel={financeWindowLabel(report)} />}
      <StaffFeeSummary onUnauthorized={onUnauthorized} />
    </div>
  );
}

function ReportSelect({ label, value, onChange, children }: {
  label: string; value: string | number; onChange: (value: string) => void; children: ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-xs font-semibold text-[#3D4E66]">{label}</label>
      <select id={id} value={value} onChange={event => onChange(event.target.value)} className={filterControlClass}>{children}</select>
    </div>
  );
}

function FinanceComparison({ rows, monthly }: { rows: FinanceYear[]; monthly: FinanceMonth[] }) {
  const orderedYears = [...rows].sort((a, b) => a.year - b.year);
  const [period, setPeriod] = useState<FinancePeriod>("year");
  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const year = rows.find(row => row.year === selectedYear)?.year ?? orderedYears.at(-1)?.year ?? 0;
  return (
    <section aria-labelledby="annual-heading" className="min-w-0 space-y-4 rounded-[8px] border border-[#D8E2EF] bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 id="annual-heading" className="text-base font-bold text-[#263449]">{period === "year" ? "Thu, chi trong 3 năm" : `Thu, chi năm ${year}`}</h2>
        <div className="grid w-full gap-2 sm:w-auto sm:grid-flow-col">
          <ReportSelect label="Kỳ thu chi" value={period} onChange={value => setPeriod(value as FinancePeriod)}>
            <option value="year">Theo năm</option>
            <option value="quarter">Theo quý</option>
            <option value="month">Theo tháng</option>
          </ReportSelect>
          {period !== "year" && <ReportSelect label="Năm thu chi" value={year} onChange={value => setSelectedYear(Number(value))}>
            {rows.map(row => <option key={row.year} value={row.year}>{row.year}</option>)}
          </ReportSelect>}
        </div>
      </div>
      {period === "year" ? <AnnualFinance orderedYears={orderedYears} /> : (
        <PeriodFinance period={period} months={monthly.filter(row => row.year === year)} year={year} />
      )}
      <p className="text-xs text-[#3D4E66]">Thu vé theo ngày thanh toán thành công. Chi nhân sự và chuyến theo ngày khởi hành, bảo dưỡng theo ngày bắt đầu, vật tư theo ngày nhập kho có giá. Kỳ tính theo giờ Việt Nam.</p>
    </section>
  );
}

const comparisonGrid = "grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-2 lg:items-start";
const comparisonChartPanel = "min-w-0 border-t border-[#D8E2EF] pt-4 lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0";

function AnnualFinance({ orderedYears }: { orderedYears: FinanceYear[] }) {
  return (
      <div className={comparisonGrid}>
        <div className="min-w-0">
          <ul className="divide-y divide-[#E8EEF8] rounded-[8px] border border-[#D8E2EF] sm:hidden">
            {orderedYears.map(row => {
              const balanceNegative = parseVnd(row.balance) < ZERO;
              return (
                <li key={row.year} className="space-y-2 p-3">
                  <h3 className="text-sm font-bold text-[#263449]">{row.year}</h3>
                  <dl className="space-y-1.5 text-xs">
                    <div className="flex flex-wrap justify-between gap-x-2">
                      <dt className="text-[#3D4E66]">Tổng thu vé</dt>
                      <dd className="font-semibold tabular-nums text-[#263449]">{formatMoney(row.revenue)}</dd>
                    </div>
                    <div className="flex flex-wrap justify-between gap-x-2">
                      <dt className="text-[#3D4E66]">Tổng chi ghi nhận</dt>
                      <dd className="tabular-nums text-[#735782]">{formatMoney(row.expenses)}</dd>
                    </div>
                    <div className="flex flex-wrap justify-between gap-x-2 font-semibold">
                      <dt className="text-[#263449]">Thu − chi</dt>
                      <dd className={cn("tabular-nums", balanceNegative ? "text-[#C62828]" : "text-[#263449]")}>
                        {formatMoney(row.balance)}
                      </dd>
                    </div>
                  </dl>
                  <ExpenseBreakdown row={row} />
                </li>
              );
            })}
          </ul>
          <div role="region" aria-label="Bảng thu chi theo năm" tabIndex={0}
            className={cn("hidden overflow-x-auto rounded-[8px] border border-[#D8E2EF] sm:block", focusBlue)}>
            <table className="w-full border-collapse text-sm">
              <thead className={headingRow}>
                <tr>
                  <th scope="col" className="px-3 py-2.5 text-left">Chỉ tiêu</th>
                  {orderedYears.map(row => (
                    <th key={row.year} scope="col" className={moneyCell}>{row.year}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8EEF8]">
                <tr className="bg-white">
                  <th scope="row" className="px-3 py-2.5 text-left font-semibold text-[#263449]">Tổng thu vé</th>
                  {orderedYears.map(row => (
                    <td key={row.year} className={cn(moneyCell, "font-semibold text-[#263449]")}>{formatMoney(row.revenue)}</td>
                  ))}
                </tr>
                <tr className="bg-[#F7FAFE]">
                  <th scope="row" className="px-3 py-2.5 text-left font-semibold text-[#735782]">Tổng chi ghi nhận</th>
                  {orderedYears.map(row => (
                    <td key={row.year} className={cn(moneyCell, "font-semibold text-[#735782]")}>{formatMoney(row.expenses)}</td>
                  ))}
                </tr>
                <tr className="bg-white text-xs text-[#3D4E66]">
                  <th scope="row" className="py-1.5 pl-6 pr-3 text-left font-normal">Nhân sự</th>
                  {orderedYears.map(row => (
                    <td key={row.year} className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">{formatMoney(row.staff_cost)}</td>
                  ))}
                </tr>
                <tr className="bg-[#F7FAFE] text-xs text-[#3D4E66]">
                  <th scope="row" className="py-1.5 pl-6 pr-3 text-left font-normal">Chi phí chuyến</th>
                  {orderedYears.map(row => (
                    <td key={row.year} className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">
                      {formatMoney(BigInt(row.departure_cost) - BigInt(row.staff_cost))}
                    </td>
                  ))}
                </tr>
                <tr className="bg-white text-xs text-[#3D4E66]">
                  <th scope="row" className="py-1.5 pl-6 pr-3 text-left font-normal">Bảo dưỡng xe</th>
                  {orderedYears.map(row => (
                    <td key={row.year} className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">{formatMoney(row.maintenance_cost)}</td>
                  ))}
                </tr>
                <tr className="bg-[#F7FAFE] text-xs text-[#3D4E66]">
                  <th scope="row" className="py-1.5 pl-6 pr-3 text-left font-normal">Vật tư nhập kho</th>
                  {orderedYears.map(row => (
                    <td key={row.year} className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">{formatMoney(row.supplies_cost)}</td>
                  ))}
                </tr>
              </tbody>
              <tfoot className="border-t-2 border-[#2458A6]/30 bg-[#E8EEF8]">
                <tr>
                  <th scope="row" className="px-3 py-2.5 text-left font-bold text-[#1A4280]">Tổng thu − chi</th>
                  {orderedYears.map(row => {
                    const balanceNegative = parseVnd(row.balance) < ZERO;
                    return (
                      <td key={row.year} className={cn(moneyCell, "font-bold", balanceNegative ? "text-[#C62828]" : "text-[#1A4280]")}>
                        {formatMoney(row.balance)}
                      </td>
                    );
                  })}
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
        <div className={comparisonChartPanel}>
          <FinanceComparisonChart period="năm" rows={orderedYears.map(row => ({ ...row, label: String(row.year), title: `Năm ${row.year}` }))} />
        </div>
      </div>
  );
}

function PeriodFinance({ period, months, year }: { period: "quarter" | "month"; months: FinanceMonth[]; year: number }) {
  const quarter = period === "quarter";
  const periodName = quarter ? "quý" : "tháng";
  const total = (rows: FinanceMonth[], key: "revenue" | "expenses" | "balance") =>
    sumVnd(rows.map(row => row[key]));
  const yearly = { revenue: total(months, "revenue"), expenses: total(months, "expenses"), balance: total(months, "balance") };
  const rows: FinanceComparisonRow[] = quarter
    ? [1, 2, 3, 4].map(index => {
      const group = months.filter(row => Math.ceil(row.month / 3) === index);
      return { label: `Q${index}`, title: `Quý ${index}`, revenue: total(group, "revenue"),
        expenses: total(group, "expenses"), balance: total(group, "balance") };
    })
    : months.map(row => ({ ...row, label: `T${row.month}`, title: `Tháng ${row.month}` }));
  const grid = quarter
    ? "grid min-w-0 grid-cols-1 gap-5 xl:grid-cols-2 xl:items-start"
    : comparisonGrid;
  const chartPanel = quarter
    ? "min-w-0 border-t border-[#D8E2EF] pt-4 xl:border-l xl:border-t-0 xl:pl-5 xl:pt-0"
    : comparisonChartPanel;

  return (
    <div className={grid}>
      <div role="region" aria-label={`Bảng thu chi theo ${periodName}`} tabIndex={0}
        className={cn("min-w-0 overflow-x-auto rounded-[8px] border border-[#D8E2EF]", focusBlue)}>
        {quarter ? <QuarterlyFinanceTable rows={rows} yearly={yearly} /> : (
          <table className="block w-full border-collapse text-sm sm:table" role="table">
            <thead className={cn(headingRow, "hidden sm:table-header-group")}><tr>
              <th scope="col" className="whitespace-nowrap px-3 py-2.5 text-left">Kỳ</th>
              <th scope="col" className={moneyCell}>Thu vé</th>
              <th scope="col" className={moneyCell}>Chi ghi nhận</th>
              <th scope="col" className={moneyCell}>Thu − chi</th>
            </tr></thead>
            <tbody className="block divide-y divide-[#E8EEF8] sm:table-row-group" role="rowgroup">
              {rows.map(row => <tr key={row.title} role="row" className="block px-3 py-2 text-[#263449] even:bg-[#F7FAFE] sm:table-row sm:p-0">
                <th scope="row" role="rowheader" className="block whitespace-nowrap pb-1 text-left font-semibold sm:table-cell sm:px-3 sm:py-2.5">{row.title}</th>
                <ComparisonMoneyCells row={row} />
              </tr>)}
            </tbody>
            <tfoot className="block border-t-2 border-[#2458A6]/30 bg-[#E8EEF8] font-bold text-[#1A4280] sm:table-footer-group" role="rowgroup"><tr role="row" className="block px-3 py-2 sm:table-row sm:p-0">
              <th scope="row" role="rowheader" className="block whitespace-nowrap pb-1 text-left sm:table-cell sm:px-3 sm:py-2.5">Cả năm</th>
              <ComparisonMoneyCells row={yearly} />
            </tr></tfoot>
          </table>
        )}
      </div>
      <div className={chartPanel}>
        <FinanceComparisonChart key={`${year}:${period}`} period={periodName} rows={rows} />
      </div>
    </div>
  );
}

type FinanceTotals = Pick<FinanceYear, "revenue" | "expenses" | "balance">;

function QuarterlyFinanceTable({ rows, yearly }: { rows: FinanceComparisonRow[]; yearly: FinanceTotals }) {
  const columns = [...rows, { ...yearly, title: "Cả năm" }];
  const quarterMoneyCell = cn(moneyCell, "xl:px-1.5");
  const metrics = [
    ["revenue", "Thu vé", "bg-white text-[#263449]"],
    ["expenses", "Chi ghi nhận", "bg-[#F7FAFE] text-[#735782]"],
    ["balance", "Thu − chi", "bg-[#E8EEF8] font-bold text-[#1A4280]"],
  ] as const;

  return (
    <table className="w-full border-separate border-spacing-0 text-xs sm:text-sm xl:text-xs 2xl:text-sm">
      <caption className="bg-[#F3F6FB] px-2 py-1.5 text-left text-xs text-[#3D4E66]">Đơn vị VND</caption>
      <thead className={headingRow}>
        <tr>
          <th scope="col" className="sticky left-0 z-10 bg-[#1A4280] px-3 py-2.5 text-left xl:px-1.5">Chỉ tiêu</th>
          {columns.map(column => (
            <th key={column.title} scope="col" className={cn(quarterMoneyCell, "last:bg-[#163669]")}>{column.title}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {metrics.map(([key, label, tone]) => (
          <tr key={key} className={tone}>
            <th scope="row" className="sticky left-0 z-10 whitespace-nowrap border-t border-[#D8E2EF] bg-inherit px-3 py-2.5 text-left font-semibold xl:px-1.5">{label}</th>
            {columns.map(column => (
              <td key={column.title} className={cn(quarterMoneyCell, "border-t border-[#D8E2EF] last:border-l last:font-semibold",
                key === "balance" && parseVnd(column.balance) < ZERO && "text-[#C62828]")}>
                {quarterAmount.format(parseVnd(column[key]))}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ComparisonMoneyCells({ row }: { row: FinanceTotals }) {
  return ([
    ["Thu vé", row.revenue, ""],
    ["Chi ghi nhận", row.expenses, "text-[#735782]"],
    ["Thu − chi", row.balance, cn("font-semibold", parseVnd(row.balance) < ZERO && "text-[#C62828]")],
  ] as const).map(([label, amount, tone]) => (
    <td key={label} role="cell" className={cn("flex items-baseline justify-between gap-2 py-0.5 text-xs tabular-nums sm:table-cell sm:px-3 sm:py-2.5 sm:text-right sm:text-sm", tone)}>
      <span className="text-[#3D4E66] sm:hidden">{label}</span><span>{formatMoney(amount)}</span>
    </td>
  ));
}

function ExpenseBreakdown({ row }: { row: FinanceYear }) {
  if (!row.expense_entries) return <p className="mt-0.5 text-xs text-[#3D4E66]">Chưa ghi nhận khoản chi</p>;
  return (
    <div className="mt-0.5 space-y-0.5 text-xs text-[#3D4E66]">
      <p>Nhân sự {formatMoney(row.staff_cost)} · Chuyến {formatMoney(BigInt(row.departure_cost) - BigInt(row.staff_cost))}</p>
      <p>Bảo dưỡng {formatMoney(row.maintenance_cost)} · Vật tư {formatMoney(row.supplies_cost)}</p>
    </div>
  );
}

function FareTable({ report, onPage }: {
  report: FinanceReport; onPage: (page: number) => void;
}) {
  const hasPeriods = report.columns.length > 0;
  const windowLabel = report.year === null ? "Ba năm gần nhất" : `Năm ${report.year}`;
  const isTopGroup = report.group_by === "trip" || report.group_by === "departure";
  const heading = tableHeading(report.group_by, report.limit);

  return (
    <div className="min-w-0 space-y-4">
      {report.items.length === 0 ? (
        <p className="py-8 text-center text-sm text-[#3D4E66]">Chưa có doanh thu vé trong kỳ đã chọn.</p>
      ) : (
        <>
          {hasPeriods && <p className="text-xs text-[#3D4E66] sm:hidden">Vuốt ngang bảng để xem đủ các cột.</p>}
          <div role="region" aria-label="Bảng tiền vé theo kỳ" tabIndex={0}
            className={cn("min-w-0 overflow-x-auto rounded-[8px] border border-[#D8E2EF]", focusBlue)}>
            <table className="w-full border-separate border-spacing-0 text-sm">
              <caption className="sr-only">{heading} · {windowLabel}, đơn vị đồng</caption>
              <thead className="bg-[#1A4280] text-xs font-semibold text-white">
                <tr>
                  <th
                    tabIndex={-1}
                    scope="col"
                    rowSpan={2}
                    className={cn(
                      "sticky left-0 z-20 min-w-28 max-w-[11rem] border-b border-r border-[#2E5CA5] bg-[#1A4280] px-2 py-2.5 text-left lg:max-w-[9.5rem] xl:max-w-[11rem] 2xl:min-w-36 2xl:max-w-[14rem] 2xl:px-3",
                      focusBlue,
                    )}
                  >
                    {heading}
                  </th>
                  <th scope="colgroup" colSpan={report.columns.length + 1} className="border-b border-[#2E5CA5] bg-[#1A4280] px-2.5 py-2 text-center 2xl:px-3">
                    {windowLabel}
                  </th>
                </tr>
                <tr>
                  {report.columns.map(column => (
                    <th key={column.label} scope="col" className={cn(fareMoneyCell, "border-b border-[#163669] bg-[#2458A6]")}>
                      {column.label}
                    </th>
                  ))}
                  <th scope="col" className={cn(fareMoneyCell, "border-b border-[#163669] bg-[#2458A6]")}>Tổng cộng</th>
                </tr>
              </thead>
              <tbody>
                {report.items.map(item => (
                  <tr key={item.id} className="bg-white even:bg-[#F7FAFE] [&_td]:border-b [&_td]:border-[#E8EEF8] [&_th]:border-b [&_th]:border-[#E8EEF8]">
                    <th scope="row" className="sticky left-0 z-10 max-w-[11rem] border-r border-[#E8EEF8] bg-inherit px-2 py-2.5 text-left font-semibold text-[#263449] lg:max-w-[9.5rem] xl:max-w-[11rem] 2xl:max-w-[14rem] 2xl:px-3">
                      {item.departure_at ? `#${item.id} · ` : ""}
                      {report.group_by === "trip" || report.group_by === "departure"
                        ? <span title={item.label}>{formatStatisticsTripName(item.label)}</span>
                        : item.label}
                      {item.departure_at && <p className="mt-0.5 text-xs font-normal tabular-nums text-[#3D4E66]">{formatVietnamTimestamp(item.departure_at)}</p>}
                      {!item.departure_at && report.group_by !== "trip" && item.id > 0 &&
                        <p className="mt-0.5 text-xs font-normal text-[#3D4E66]">#{item.id}</p>}
                    </th>
                    {item.amounts.map((amount, index) => (
                      <td key={report.columns[index].label} className={cn(fareMoneyCell, "text-[#263449]")}>
                        {parseVnd(amount).toLocaleString("vi-VN")}
                      </td>
                    ))}
                    <td className={cn(fareMoneyCell, "font-semibold text-[#263449]")}>{formatMoney(item.total)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-[#E8EEF8] font-bold text-[#1A4280]">
                <tr>
                  <th scope="row" className="sticky left-0 z-10 max-w-[11rem] border-t-2 border-r border-[#2458A6]/30 bg-[#E8EEF8] px-2 py-2.5 text-left lg:max-w-[9.5rem] xl:max-w-[11rem] 2xl:max-w-[14rem] 2xl:px-3">
                    Tổng tiền vé trong kỳ
                  </th>
                  {report.period_amounts.map((amount, index) => (
                    <td key={report.columns[index].label} className={cn(fareMoneyCell, "border-t-2 border-[#2458A6]/30")}>
                      {parseVnd(amount).toLocaleString("vi-VN")}
                    </td>
                  ))}
                  <td className={cn(fareMoneyCell, "border-t-2 border-[#2458A6]/30")}>{formatMoney(report.period_total)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          {isTopGroup ? (
            <p className="text-xs text-[#3D4E66]">
              Đang hiển thị {report.items.length} {report.group_by === "trip" ? "tuyến" : "chuyến"} dẫn đầu theo bộ lọc Top {report.limit}.
            </p>
          ) : (
            <p className="text-xs text-[#3D4E66]">
              Bảng hiển thị tối đa 20 dòng mỗi trang.
            </p>
          )}
        </>
      )}
      <Pagination label="Phân trang thống kê" page={report.page} hasMore={report.has_more} onChange={onPage} />
    </div>
  );
}
