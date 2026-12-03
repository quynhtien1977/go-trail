"use client";

import { useState } from "react";
import { buttonOutline, Notice } from "@/components/accounts/ui-parts";
import { useLoad } from "@/components/accounts/use-load";
import { SelectField } from "@/components/staff-ops/shared";
import { formatMoney, parseVnd } from "@/lib/admin-insights-ui";
import { AccountClientError, request } from "@/lib/customer-account-ui";
import type { StaffFeeTotal } from "@/schemas/expense";

const endpoint = "/api/admin/departure-costs";
const ZERO = BigInt(0);

export function StaffFeeSummary({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [current] = useState(() =>
    Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric" }).format(new Date())),
  );
  const [year, setYear] = useState(String(current));
  const [month, setMonth] = useState("");
  const url = `${endpoint}?year=${year}${month ? `&month=${month}` : ""}`;

  const { state, reload } = useLoad<StaffFeeTotal[]>(url, async signal => {
    try {
      return await request<StaffFeeTotal[]>(url, signal);
    } catch (error) {
      if (!signal.aborted && error instanceof AccountClientError && error.status === 401) {
        onUnauthorized();
      }
      throw error;
    }
  });

  const totalAmount = state.phase === "ready"
    ? state.data.reduce((sum, row) => sum + parseVnd(row.amount), ZERO)
    : ZERO;

  return (
    <section
      id="staff-fees"
      aria-labelledby="staff-fee-summary-heading"
      className="min-w-0 space-y-4 rounded-[8px] border border-[#D8E2EF] bg-white p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="staff-fee-summary-heading" className="text-base font-bold text-[#263449]">
              Thù lao nhân sự theo kỳ
            </h2>
            <span className="rounded-[5px] bg-[#E8EEF8] px-2.5 py-0.5 text-xs font-semibold text-[#2458A6]">
              Theo tháng/năm khởi hành
            </span>
          </div>
          <p className="mt-1 text-sm text-[#3D4E66]">
            Tổng hợp các khoản thù lao nhân sự đã ghi trên chuyến theo ngày khởi hành. Doanh thu vé và sổ chi có thể dùng mốc thời gian khác; bảng này không phải bảng lương tháng hay bằng chứng đã chuyển tiền.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        <div className="w-full sm:w-44">
          <SelectField
            id="fee-year"
            label="Năm khởi hành"
            value={year}
            onChange={setYear}
            options={[0, 1, 2].map(n => ({ value: String(current - n), label: String(current - n) }))}
          />
        </div>
        <div className="w-full sm:w-44">
          <SelectField
            id="fee-month"
            label="Tháng khởi hành"
            value={month}
            onChange={setMonth}
            options={[
              { value: "", label: "Cả năm" },
              ...Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: `Tháng ${i + 1}` })),
            ]}
          />
        </div>
      </div>

      {state.phase === "loading" && <p role="status" className="text-sm text-[#3D4E66]">Đang tải thù lao…</p>}
      {state.phase === "error" && (
        <Notice
          tone="danger"
          title="Không tải được thù lao"
          action={<button type="button" className={buttonOutline} onClick={reload}>Thử lại</button>}
        />
      )}
      {state.phase === "ready" && (state.data.length ? (
        <div
          role="region"
          aria-label="Bảng thù lao nhân sự theo kỳ"
          tabIndex={0}
          className="overflow-x-auto rounded-[8px] border border-[#D8E2EF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2458A6]"
        >
          <table className="w-full text-left text-sm">
            <caption className="sr-only">
              Thù lao nhân sự theo tháng hoặc năm khởi hành
            </caption>
            <thead className="border-b border-[#163669] bg-[#1A4280] text-xs font-semibold text-white">
              <tr>
                <th scope="col" className="px-3 py-2.5">Nhân sự</th>
                <th scope="col" className="px-3 py-2.5 text-right">Số chuyến</th>
                <th scope="col" className="px-3 py-2.5 text-right">Thù lao đã ghi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E8EEF8]">
              {state.data.map(row => (
                <tr key={row.staff_id} className="bg-white even:bg-[#F7FAFE]">
                  <th scope="row" className="px-3 py-2.5 font-medium text-[#263449]">
                    {row.full_name}
                    <span className="ml-1.5 font-mono text-xs font-normal text-[#3D4E66]">#{row.staff_id}</span>
                  </th>
                  <td className="px-3 py-2.5 text-right tabular-nums text-[#263449]">{row.departures}</td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-[#263449]">
                    {formatMoney(row.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t-2 border-[#2458A6]/30 bg-[#E8EEF8] font-bold text-[#1A4280]">
              <tr>
                <th scope="row" colSpan={2} className="px-3 py-2.5 text-left">
                  Tổng thù lao đã ghi trong kỳ
                </th>
                <td className="px-3 py-2.5 text-right tabular-nums">
                  {formatMoney(totalAmount)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      ) : (
        <p className="text-sm text-[#3D4E66]">Chưa ghi nhận thù lao trong kỳ này.</p>
      ))}
    </section>
  );
}
