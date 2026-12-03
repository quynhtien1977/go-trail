"use client";

import { openRecordFromRow, recordRowClass } from "@/components/ui/record-activation";
import { cn } from "@/lib/utils";

import { filterGridClass } from "@/components/ui/filter-toolbar";
import { useId, useState, type ReactNode } from "react";
import { Notice, buttonOutline } from "@/components/accounts/ui-parts";
import { useLoad } from "@/components/accounts/use-load";
import { filterControlClass } from "@/components/ui/filter-toolbar";
import { dashboardClient, formatMoney, isUnauthorizedLoad, parseVnd, ratioPercent, vietnamDate, watchUnauthorized } from "@/lib/admin-insights-ui";
import { formatDate } from "@/lib/customer-account-ui";
import type { FinanceGroup, FinancePeriod, FinanceReport, FinanceYear } from "@/schemas/report";

const groupLabels = { trip: "Tuyến trekking", departure: "Chuyến khởi hành", staff: "Nhân viên phụ trách", customer: "Khách hàng" } satisfies Record<FinanceGroup, string>;
const tableLabels = { ...groupLabels, trip: "Top 10 tuyến", departure: "Top 10 chuyến" };
const moneyCell = "whitespace-nowrap px-3 py-2.5 text-right tabular-nums";
const headingRow = "border-b border-[#E0E0E0] bg-[#F8F9FA] text-sm";

export function FinanceReportView({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [latestYear] = useState(() => Number(vietnamDate(new Date()).slice(0, 4)));
  const [query, setQuery] = useState({
    year: latestYear, group: "trip" as FinanceGroup, period: "quarter" as FinancePeriod,
    startMonth: 1, months: 3, page: 1,
  });
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const load = useLoad<FinanceReport>(JSON.stringify(query), signal =>
    watchUnauthorized(dashboardClient.finance(query, signal), signal, onUnauthorized));
  const state = load.state;
  if (isUnauthorizedLoad(state)) return null;
  const report = state.phase === "ready" ? state.data : null;

  function apply(change: Partial<typeof query>) {
    setSelectedId(null);
    setQuery(previous => ({ ...previous, page: 1, ...change }));
  }

  return (
    <div className="space-y-6">
      {report && <AnnualFinance rows={report.annual} />}
      <section aria-labelledby="fare-heading" className="min-w-0 space-y-4 rounded-[5px] border border-[#E0E0E0] bg-white p-4 sm:p-5">
        <div>
          <h2 id="fare-heading" className="text-base font-bold">Tiền vé theo kỳ</h2>
          <p className="mt-1 text-sm text-[#5C636A]">Tính theo lần thanh toán thành công đầu tiên, giờ Việt Nam.</p>
        </div>
        <div className={filterGridClass}>
          <ReportSelect label="Năm" value={query.year} onChange={value => apply({ year: Number(value) })}>
            {[latestYear, latestYear - 1, latestYear - 2].map(year => <option key={year} value={year}>{year}</option>)}
          </ReportSelect>
          <ReportSelect label="Xem theo" value={query.group} onChange={value => apply({ group: value as FinanceGroup })}>
            {Object.entries(groupLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </ReportSelect>
          <ReportSelect label="Kỳ báo cáo" value={query.period} onChange={value => apply({ period: value as FinancePeriod })}>
            <option value="quarter">Theo quý</option>
            <option value="year">Cả năm</option>
            <option value="month">Theo tháng</option>
          </ReportSelect>
          {query.period === "month" && <>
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
        {state.phase === "loading" && <p role="status" className="py-6 text-sm text-[#5C636A]">Đang tải số liệu…</p>}
        {state.phase === "error" && <Notice tone="danger" title="Không tải được thống kê"
          action={<button type="button" className={buttonOutline} onClick={load.reload}>Thử lại</button>} />}
        {report && (
          <FareTable report={report} selectedId={selectedId} onSelect={setSelectedId}
            onPage={page => apply({ page })} />
        )}
      </section>
    </div>
  );
}

function ReportSelect({ label, value, onChange, children }: {
  label: string; value: string | number; onChange: (value: string) => void; children: ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-xs font-semibold text-neutral-700">{label}</label>
      <select id={id} value={value} onChange={event => onChange(event.target.value)} className={filterControlClass}>{children}</select>
    </div>
  );
}

function AnnualFinance({ rows }: { rows: FinanceYear[] }) {
  return (
    <section aria-labelledby="annual-heading" className="min-w-0 space-y-3 rounded-[5px] border border-[#E0E0E0] bg-white p-4 sm:p-5">
      <h2 id="annual-heading" className="text-base font-bold">Thu, chi trong 3 năm</h2>
      <ul className="divide-y divide-[#E0E0E0] rounded-[5px] border border-[#E0E0E0] sm:hidden">
        {rows.map(row => (
          <li key={row.year} className="space-y-2 p-3">
            <h3 className="text-sm font-bold">{row.year}</h3>
            <dl className="space-y-1.5 text-xs">
              <div className="flex flex-wrap justify-between gap-x-2">
                <dt>Tổng thu vé</dt><dd className="tabular-nums">{formatMoney(row.revenue)}</dd>
              </div>
              <div className="flex flex-wrap justify-between gap-x-2">
                <dt>Tổng chi ghi nhận</dt><dd className="tabular-nums">{formatMoney(row.expenses)}</dd>
              </div>
              <div className="flex flex-wrap justify-between gap-x-2 font-semibold">
                <dt>Thu − chi</dt><dd className="tabular-nums">{formatMoney(row.balance)}</dd>
              </div>
            </dl>
            <ExpenseBreakdown row={row} />
          </li>
        ))}
      </ul>
      <div role="region" aria-label="Bảng thu chi theo năm" tabIndex={0}
        className="hidden overflow-x-auto rounded-[5px] border border-[#E0E0E0] focus-visible:outline-2 focus-visible:outline-[#186734] sm:block">
        <table className="w-full min-w-[480px] text-sm">
          <thead className={headingRow}>
            <tr>
              <th scope="col" className="px-3 py-2.5 text-left">Năm</th>
              <th scope="col" className={moneyCell}>Tổng thu vé</th>
              <th scope="col" className={moneyCell}>Tổng chi ghi nhận</th>
              <th scope="col" className={moneyCell}>Thu − chi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E0E0E0]">
            {rows.map(row => (
              <tr key={row.year}>
                <th scope="row" className="px-3 py-2.5 text-left font-semibold">{row.year}</th>
                <td className={moneyCell}>{formatMoney(row.revenue)}</td>
                <td className={moneyCell}>
                  <span>{formatMoney(row.expenses)}</span>
                  <ExpenseBreakdown row={row} />
                </td>
                <td className={moneyCell + " font-semibold"}>{formatMoney(row.balance)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-[#5C636A]">Chi phí nhân sự và chuyến theo ngày khởi hành, bảo dưỡng theo ngày bắt đầu, vật tư theo ngày nhập kho có giá.</p>
    </section>
  );
}

function ExpenseBreakdown({ row }: { row: FinanceYear }) {
  if (!row.expense_entries) return <p className="mt-0.5 text-xs text-[#5C636A]">Chưa ghi nhận khoản chi</p>;
  return (
    <div className="mt-0.5 space-y-0.5 text-xs text-[#5C636A]">
      <p>Nhân sự {formatMoney(row.staff_cost)} · Chuyến {formatMoney(BigInt(row.departure_cost) - BigInt(row.staff_cost))}</p>
      <p>Bảo dưỡng {formatMoney(row.maintenance_cost)} · Vật tư {formatMoney(row.supplies_cost)}</p>
    </div>
  );
}

function FareTable({ report, selectedId, onSelect, onPage }: {
  report: FinanceReport; selectedId: number | null; onSelect: (value: number | null) => void; onPage: (page: number) => void;
}) {
  const selected = report.items.find(item => item.id === selectedId);
  const hasChart = report.columns.length > 0;
  return (
    <>
      {report.items.length === 0 ? (
        <p className="border-t border-[#E0E0E0] py-6 text-sm text-[#5C636A]">Chưa có doanh thu vé trong kỳ đã chọn.</p>
      ) : (
        <>
          {hasChart && <p className="text-xs text-[#5C636A] sm:hidden">Vuốt ngang bảng để xem đủ các cột.</p>}
          <div className={hasChart ? "grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_230px]" : "min-w-0"}>
          <div role="region" aria-label="Bảng tiền vé theo kỳ" tabIndex={0}
            className="min-w-0 overflow-x-auto rounded-[5px] border border-[#E0E0E0] focus-visible:outline-2 focus-visible:outline-[#186734]">
            <table className="w-full text-sm">
              <caption className="sr-only">{tableLabels[report.group_by]} năm {report.year}, đơn vị đồng</caption>
              <thead className={headingRow}>
                <tr>
                  <th scope="col" rowSpan={2} className="min-w-36 px-3 py-2.5 text-left">
                    {tableLabels[report.group_by]}
                  </th>
                  <th scope="colgroup" colSpan={report.columns.length + 1} className="border-b border-[#E0E0E0] px-3 py-2 text-center">Năm {report.year}</th>
                </tr>
                <tr>
                  {report.columns.map(column => <th key={column.label} scope="col" className={moneyCell}>{column.label}</th>)}
                  <th scope="col" className={moneyCell}>Tổng cộng</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E0E0E0]">
                {report.items.map(item => (
                  <tr key={item.id} className={cn(hasChart && recordRowClass, selected?.id === item.id && "bg-[#E8F5E9]")}
                    onClick={hasChart ? openRecordFromRow : undefined}>
                    <th scope="row" className="px-3 py-2.5 text-left font-semibold">
                      {hasChart
                        ? <button type="button" data-record aria-pressed={selected?.id === item.id}
                          className="text-left text-[#186734] hover:underline focus-visible:underline"
                          onClick={() => onSelect(selected?.id === item.id ? null : item.id)}>
                          {item.departure_at ? `#${item.id} · ` : ""}{item.label}
                        </button>
                        : <>{item.departure_at ? `#${item.id} · ` : ""}{item.label}</>}
                      {item.departure_at && <p className="mt-0.5 text-xs font-normal text-[#5C636A]">{formatDate(item.departure_at)}</p>}
                      {!item.departure_at && report.group_by !== "trip" && item.id > 0 &&
                        <p className="mt-0.5 text-xs font-normal text-[#5C636A]">#{item.id}</p>}
                    </th>
                    {item.amounts.map((amount, index) => (
                      <td key={report.columns[index].label} className={moneyCell}>{parseVnd(amount).toLocaleString("vi-VN")}</td>
                    ))}
                    <td className={moneyCell + " font-semibold"}>{formatMoney(item.total)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-[#E0E0E0] bg-[#F8F9FA] font-semibold">
                <tr>
                  <th scope="row" className="px-3 py-2.5 text-left">Tổng tiền vé trong kỳ</th>
                  {report.period_amounts.map((amount, index) => (
                    <td key={report.columns[index].label} className={moneyCell}>{parseVnd(amount).toLocaleString("vi-VN")}</td>
                  ))}
                  <td className={moneyCell}>{formatMoney(report.period_total)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          {hasChart && <FareBars labels={report.columns.map(column => column.label)}
            amounts={selected?.amounts ?? report.period_amounts} title={selected?.label ?? "Tổng tiền vé trong kỳ"}
            onReset={selected ? () => onSelect(null) : undefined} />}
          </div>
        </>
      )}
      {(report.page > 1 || report.has_more) && (
        <nav aria-label="Phân trang thống kê" className="flex items-center justify-end gap-2">
          <button type="button" className={buttonOutline} disabled={report.page === 1}
            onClick={() => onPage(report.page - 1)}>Trang trước</button>
          <span className="px-1 text-sm">Trang {report.page}</span>
          <button type="button" className={buttonOutline} disabled={!report.has_more}
            onClick={() => onPage(report.page + 1)}>Trang sau</button>
        </nav>
      )}
    </>
  );
}

function FareBars({ labels, amounts, title, onReset }: { labels: string[]; amounts: string[]; title: string; onReset?: () => void }) {
  const max = amounts.map(parseVnd).reduce((largest, amount) => amount > largest ? amount : largest, BigInt(0));
  return (
    <figure className="min-w-0 self-start rounded-[5px] border border-[#E0E0E0] bg-[#F8F9FA] p-4">
      <figcaption aria-live="polite" className="mb-4 text-sm font-bold">
        <span className="wrap-anywhere">{title}</span>
        {onReset && <button type="button" onClick={onReset}
          className="mt-1 block min-h-8 text-xs font-semibold text-[#186734] underline">Xem tổng trong kỳ</button>}
      </figcaption>
      <ol className="space-y-3">
        {amounts.map((amount, index) => (
          <li key={labels[index]}>
            <div className="mb-1 flex flex-wrap justify-between gap-x-2 text-xs">
              <span>{labels[index]}</span><span className="font-semibold tabular-nums">{formatMoney(amount)}</span>
            </div>
            <div aria-hidden="true" className="h-2 overflow-hidden rounded-sm bg-neutral-200">
              <div className="h-full rounded-sm bg-[#186734]" style={{ width: `${ratioPercent(amount, max)}%` }} />
            </div>
          </li>
        ))}
      </ol>
    </figure>
  );
}
