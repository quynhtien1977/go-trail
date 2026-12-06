// Q04 admin screens: dashboard, audit log and system settings — labels, pure helpers and the browser client
// for the admin APIs (SCRUM-45/46/49): /api/admin/reports/revenue, /api/staff/dashboard, /api/admin/audit,
// /api/admin/settings. No React or server imports, so it is unit-tested.

import type { Role } from "@/schemas/auth";
import type { Page, TripSummaryDto } from "@/schemas/catalog";
import { settingRanges } from "@/schemas/admin";
import type { FinanceActivity, FinanceGroup, FinancePeriod, FinanceReport, FinancePeriodRanking, QuarterlyRevenueReport } from "@/schemas/report";
import { AccountClientError, ROLE_LABELS, STATUS_LABELS, formatCount, formatVnd, request, type AccountStatus, type Tone } from "@/lib/customer-account-ui";

export function isUnauthorizedError(cause: unknown): boolean {
  return cause instanceof AccountClientError && (cause.status === 401 || cause.code === "UNAUTHENTICATED");
}

export function isUnauthorizedLoad(state: { phase: string; status?: number; code?: string }): boolean {
  return state.phase === "error" && (state.status === 401 || state.code === "UNAUTHENTICATED");
}

export function watchUnauthorized<T>(promise: Promise<T>, signal: AbortSignal, onUnauthorized: () => void): Promise<T> {
  return promise.catch((cause) => {
    if (!signal.aborted && isUnauthorizedError(cause)) onUnauthorized();
    throw cause;
  });
}

// ---------- Shared labels ----------

export const DEPARTURE_STATUS_LABELS = {
  Draft: "Nháp", Open: "Đang mở bán", Closed: "Đã đóng bán", Confirmed: "Đã xác nhận chạy",
  Running: "Đang chạy", Ended: "Đã kết thúc", Cancelled: "Đã hủy · Dữ liệu cũ", Rescheduled: "Đã dời lịch · Dữ liệu cũ",
} as const;
export const VEHICLE_STATUS_LABELS = { Ready: "Sẵn sàng", Maintenance: "Bảo dưỡng", Inactive: "Ngừng hoạt động" } as const;

// ---------- Dates (reports take YYYY-MM-DD in Vietnam time) ----------

const vnDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" });
export function vietnamDate(date: Date): string {
  return vnDate.format(date);
}
export function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}
export function formatShortDate(isoDate: string): string {
  const [, month, day] = isoDate.split("-");
  return `${day}/${month}`;
}
export function formatIsoDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-");
  return `${day}/${month}/${year}`;
}

// ---------- Dashboard ----------

export type DashboardPeriod = "today" | "7d" | "30d" | "month";
export const DASHBOARD_PERIODS: readonly { value: DashboardPeriod; label: string }[] = [
  { value: "today", label: "Hôm nay" }, { value: "7d", label: "7 ngày gần nhất" },
  { value: "30d", label: "30 ngày gần nhất" }, { value: "month", label: "Tháng này" },
];
export type DateRange = { from: string; to: string };

export function periodRange(period: DashboardPeriod, now: Date): DateRange {
  const today = vietnamDate(now);
  if (period === "today") return { from: today, to: today };
  if (period === "7d") return { from: addDays(today, -6), to: today };
  if (period === "30d") return { from: addDays(today, -29), to: today };
  return { from: `${today.slice(0, 8)}01`, to: today };
}
// Same length window immediately before `range`, for the growth figure.
export function previousRange(range: DateRange): DateRange {
  const length = daysBetween(range.from, range.to);
  return { from: addDays(range.from, -length), to: addDays(range.from, -1) };
}

export type RevenueMetrics = {
  ticket_revenue: string; received: string; surplus: string; needs_review_amount: string;
  needs_review_count: number; pending: number; paid: number; expired: number;
};
export type RevenueReport = { group_by: "day" | "trip" | "departure"; totals: RevenueMetrics; groups: (RevenueMetrics & { bucket: string | null })[] };
export type StaffDashboard = {
  operations: { departures: number; vehicles: number; staff: number; seats: number; seats_sold: number };
  passengers?: { bookers: number; valid_tickets: number; checked_in: number };
  warehouse_low_stock_now?: { items: { item_id: number; name: string; unit: string; low_stock_threshold: number | null; on_hand: number }[]; next_cursor: number | null };
  revenue?: RevenueMetrics;
};

const ZERO = BigInt(0);
const ONE = BigInt(1);
const TWO = BigInt(2);
const TEN = BigInt(10);
const THOUSAND = BigInt(1000);
const FIFTY_K = BigInt(50_000);
const HUNDRED_K = BigInt(100_000);

export function parseVnd(value: string | number | bigint): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") return Number.isFinite(value) ? BigInt(Math.trunc(value)) : ZERO;
  const trimmed = value.trim();
  if (!/^-?\d+$/.test(trimmed)) return ZERO;
  return BigInt(trimmed);
}

export function sumVnd(values: readonly (string | number | bigint)[]): string {
  return values.reduce<bigint>((total, item) => total + parseVnd(item), ZERO).toString();
}

export function ratioPercent(part: number | string | bigint, whole: number | string | bigint): number {
  const divisor = parseVnd(whole);
  if (divisor <= ZERO) return 0;
  const dividend = parseVnd(part);
  if (dividend <= ZERO) return 0;
  if (dividend >= divisor) return 100;
  return Number((dividend * THOUSAND) / divisor) / 10;
}

// Fills days without payments with "0" so the chart has one bar per day without losing VND integer precision.
export function dailySeries(range: DateRange, report: RevenueReport): { date: string; amount: string }[] {
  const byDay = new Map<string, bigint>();
  for (const group of report.groups) {
    if (!group.bucket) continue;
    byDay.set(group.bucket, (byDay.get(group.bucket) ?? ZERO) + parseVnd(group.ticket_revenue));
  }
  return Array.from({ length: daysBetween(range.from, range.to) }, (_, index) => {
    const date = addDays(range.from, index);
    return { date, amount: (byDay.get(date) ?? ZERO).toString() };
  });
}

export type RouteRevenue = { label: string; amount: string; other?: boolean };
// Top `limit` trips by ticket revenue using exact BigInt comparisons; parts always add up to the total.
export function routeBreakdown(report: RevenueReport, tripNames: ReadonlyMap<number, string>, limit = 4): RouteRevenue[] {
  const rows = report.groups
    .map((group) => ({ id: Number(group.bucket), amount: parseVnd(group.ticket_revenue) }))
    .filter((row) => row.amount > ZERO)
    .sort((a, b) => (b.amount > a.amount ? 1 : b.amount < a.amount ? -1 : 0));
  const top = rows.slice(0, limit).map((row) => ({ label: tripNames.get(row.id) ?? `Tuyến #${row.id}`, amount: row.amount.toString() }));
  const rest = rows.slice(limit).reduce((total, row) => total + row.amount, ZERO);
  return rest > ZERO ? [...top, { label: "Các tuyến khác", amount: rest.toString(), other: true }] : top;
}

export function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
export function percent(part: number | string | bigint, whole: number | string | bigint): string {
  const divisor = parseVnd(whole);
  if (divisor <= ZERO) return "0%";
  const dividend = parseVnd(part);
  if (dividend <= ZERO) return "0%";
  const tenths = Number((dividend * THOUSAND + divisor / TWO) / divisor) / 10;
  return `${tenths.toLocaleString("vi-VN")}%`;
}
export function growth(current: number | string | bigint, previous: number | string | bigint): string | null {
  const prev = parseVnd(previous);
  if (prev <= ZERO) return null;
  const diff = parseVnd(current) - prev;
  const sign = diff < ZERO ? -1 : 1;
  const absDiff = diff < ZERO ? -diff : diff;
  const value = (Number((absDiff * THOUSAND + prev / TWO) / prev) * sign) / 10;
  return `${value > 0 ? "+" : ""}${value.toLocaleString("vi-VN")}%`;
}
export function formatMoney(value: number | string | bigint): string {
  if (typeof value === "bigint") return formatVnd(value.toString());
  return formatVnd(String(typeof value === "number" ? Math.round(value) : value));
}
// Short axis label: 30.400.000 → "30,4tr", preserving BigInt precision up to display scale.
export function formatMillions(value: number | string | bigint): string {
  const amount = parseVnd(value);
  const sign = amount < ZERO ? "-" : "";
  const abs = amount < ZERO ? -amount : amount;
  const tenths = (abs + FIFTY_K) / HUNDRED_K;
  const whole = tenths / TEN;
  const frac = tenths % TEN;
  return frac === ZERO ? `${sign}${whole.toLocaleString("vi-VN")}tr` : `${sign}${whole.toLocaleString("vi-VN")},${frac}tr`;
}

const FIFTY = BigInt(50);
const HUNDRED = BigInt(100);
const THOUSAND_VND = BigInt(1_000);
const MILLION_VND = BigInt(1_000_000);
const FIFTY_M = BigInt(50_000_000);
const HUNDRED_M = BigInt(100_000_000);
const BILLION_VND = BigInt(1_000_000_000);

function formatScaledUnit(abs: bigint, halfStep: bigint, step: bigint, unit: string, sign: string): string {
  const tenths = (abs + halfStep) / step;
  const whole = tenths / TEN;
  const frac = tenths % TEN;
  const numberText = frac === ZERO ? whole.toLocaleString("vi-VN") : `${whole.toLocaleString("vi-VN")},${frac}`;
  return `${sign}${numberText} ${unit}`;
}

// Compact readout for an individual bar. Axis ticks use exact labels.
export function formatVndCompact(value: number | string | bigint): string {
  const amount = parseVnd(value);
  if (amount === ZERO) return "0 ₫";
  const sign = amount < ZERO ? "-" : "";
  const abs = amount < ZERO ? -amount : amount;
  if (abs < THOUSAND_VND) return `${sign}${abs.toString()} ₫`;
  if (abs < MILLION_VND) return formatScaledUnit(abs, FIFTY, HUNDRED, "nghìn", sign);
  if (abs < BILLION_VND) return formatScaledUnit(abs, FIFTY_K, HUNDRED_K, "tr", sign);
  return formatScaledUnit(abs, FIFTY_M, HUNDRED_M, "tỷ", sign);
}

const chartUnits = [
  { divisor: BigInt("1000000000000000"), label: "triệu tỷ" },
  { divisor: BigInt("1000000000000"), label: "nghìn tỷ" },
  { divisor: BILLION_VND, label: "tỷ" },
  { divisor: MILLION_VND, label: "tr" },
  { divisor: THOUSAND_VND, label: "nghìn" },
] as const;

export function formatVndAxisTick(value: bigint): string {
  const unit = chartUnits.find(({ divisor }) => value >= divisor);
  if (!unit) return formatVndCompact(value);
  const whole = (value / unit.divisor).toLocaleString("vi-VN");
  const fraction = (value % unit.divisor).toString().padStart(unit.divisor.toString().length - 1, "0").replace(/0+$/, "");
  return `${whole}${fraction ? `,${fraction}` : ""} ${unit.label}`;
}

export function formatStatisticsTripName(name: string): string {
  const normalized = name.trim().replace(/\s+/g, " ");
  const withoutPrefixes = normalized.replace(
    /^(?:(?:Trekking|Hiking & Cycling)(?:\s*[-–—:]\s*|\s+)|Trail Bus\s*[-–—:]\s*)+/i,
    "",
  ).trim();
  return withoutPrefixes || normalized;
}

export function shortenChartLabel(label: string, maxLength = 16): string {
  const normalized = label.trim().replace(/\s+/g, " ");
  if (normalized.length <= maxLength) return normalized;
  const slice = normalized.slice(0, Math.max(2, maxLength - 1));
  const lastSpace = slice.lastIndexOf(" ");
  const boundary = lastSpace >= Math.floor(slice.length * 0.45) ? slice.slice(0, lastSpace) : slice;
  return `${boundary.replace(/[-–—.,:;\s]+$/, "") || slice}…`;
}

export type ChartTick = { key: string; value: bigint; bottomPercent: number };

export function buildChartScale(values: readonly (string | number | bigint)[]): { max: bigint; ticks: ChartTick[] } {
  const highest = values.reduce<bigint>((largest, item) => {
    const current = parseVnd(item);
    return current > largest ? current : largest;
  }, ZERO);
  if (highest === ZERO) return { max: ZERO, ticks: [{ key: "0", value: ZERO, bottomPercent: 0 }] };

  // Use a round step with at most six equal intervals, rounded up to whole VND.
  const maxIntervals = BigInt(6);
  const minimumStep = (highest + maxIntervals - ONE) / maxIntervals;
  const magnitude = TEN ** BigInt(minimumStep.toString().length - 1);
  const five = magnitude * BigInt(5);
  const step = [magnitude, magnitude * TWO, five / TWO, five].find(value => value >= minimumStep) ?? magnitude * TEN;
  const intervals = (highest + step - ONE) / step;
  const max = intervals * step;
  const ticks = Array.from({ length: Number(intervals) + 1 }, (_, index) => {
    const value = BigInt(index) * step;
    return { key: value.toString(), value, bottomPercent: index * 100 / Number(intervals) };
  });
  return { max, ticks };
}

export function barHeightPercent(value: string | number | bigint, max: bigint): number {
  const amount = parseVnd(value);
  if (amount <= ZERO || max <= ZERO) return 0;
  return Math.max(ratioPercent(amount, max), 0.1);
}

export function financeWindowLabel(report: Pick<FinanceReport, "year" | "period" | "columns">): string {
  if (report.year === null) return "Ba năm gần nhất";
  if (report.period === "year") return `Cả năm ${report.year}`;
  if (report.period === "quarter") return `Năm ${report.year} · Theo quý`;
  const first = report.columns[0]?.label;
  const last = report.columns[report.columns.length - 1]?.label;
  if (first && last && first !== last) return `Năm ${report.year} · ${first} – ${last}`;
  return `Năm ${report.year} · ${first ?? "Theo tháng"}`;
}

export const FINANCE_TOP_OPTIONS = [5, 10, 20] as const;

const NEXT_FINANCE_LIMIT: Record<number, number> = { 5: 10, 10: 20, 20: 30, 30: 40, 40: 50 };

export function nextFinanceLimit(current: number): number | null {
  if (current < 5) return 5;
  if (current >= 50) return null;
  return NEXT_FINANCE_LIMIT[current] ?? Math.min(50, Math.ceil((current + 1) / 10) * 10);
}

export const financeGroupNames = {
  trip: "tuyến",
  departure: "chuyến",
  staff: "nhân viên",
  customer: "khách hàng",
} satisfies Record<FinanceGroup, string>;

export function financeRankingLabel(group: FinanceGroup, { id, label }: FinancePeriodRanking["items"][number]): string {
  if (group === "departure") return `#${id} · ${formatStatisticsTripName(label)}`;
  if (group === "trip") return formatStatisticsTripName(label);
  return label;
}

export const ANNUAL_DONUT_COLORS = [
  "#1A4280",
  "#2458A6",
  "#4F7BC0",
  "#8A5A00",
  "#186734",
  "#38738A",
  "#66549A",
  "#9C5443",
  "#455D79",
  "#767629",
] as const;
export const ANNUAL_DONUT_OTHER_COLOR = "#735782";

export type AnnualDonutSlice = {
  key: string;
  label: string;
  amount: string;
  percentLabel: string;
  share: number;
  color: string;
};

export type AnnualDonutModel = {
  label: string;
  total: string;
  slices: AnnualDonutSlice[];
};

export function buildAnnualDonutSlices(ranking: FinancePeriodRanking, group: FinanceGroup): AnnualDonutModel {
  const total = parseVnd(ranking.total);
  if (total <= ZERO) {
    return { label: ranking.label, total: "0", slices: [] };
  }

  const makeSlice = (key: string, label: string, amount: bigint, color: string): AnnualDonutSlice => ({
      key,
      label,
      amount: amount.toString(),
      percentLabel: percent(amount, total),
      share: Number(amount) / Number(total),
      color,
  });
  const slices = ranking.items.map((item, index) => makeSlice(
    String(item.id), financeRankingLabel(group, item), parseVnd(item.amount),
    ANNUAL_DONUT_COLORS[index % ANNUAL_DONUT_COLORS.length],
  ));
  const otherAmount = parseVnd(ranking.other_amount);
  if (otherAmount > ZERO) {
    slices.push(makeSlice("other", `Các ${financeGroupNames[group]} khác`, otherAmount, ANNUAL_DONUT_OTHER_COLOR));
  }

  return {
    label: ranking.label,
    total: total.toString(),
    slices,
  };
}

export type ActivityStatusDef = { status: string; label: string; tone: Tone; priority?: boolean; omitIfZero?: boolean };
export type ActivityStatusItem = ActivityStatusDef & { count: number; amount?: string };

export const FINANCE_PAYMENT_DEFS: readonly ActivityStatusDef[] = [
  { status: "NeedsReview", label: "Chờ đối soát", tone: "warning", priority: true },
  { status: "Success", label: "Đã ghi nhận", tone: "success" },
];
export const FINANCE_INVOICE_DEFS: readonly ActivityStatusDef[] = [
  { status: "Pending", label: "Chờ thanh toán", tone: "warning", priority: true },
  { status: "Paid", label: "Đã thanh toán", tone: "success" },
  { status: "Expired", label: "Hết hạn giữ ghế", tone: "neutral" },
  { status: "Cancelled", label: "Đã hủy · Dữ liệu cũ", tone: "danger", omitIfZero: true },
];
export const FINANCE_TICKET_DEFS: readonly ActivityStatusDef[] = [
  { status: "Pending", label: "Giữ ghế · chờ thanh toán", tone: "warning" },
  { status: "Valid", label: "Vé hợp lệ", tone: "success" },
  { status: "Cancelled", label: "Không còn hiệu lực", tone: "neutral" },
];
export const FINANCE_DEPARTURE_DEFS: readonly ActivityStatusDef[] = [
  { status: "Draft", label: "Nháp", tone: "warning", priority: true },
  { status: "Open", label: "Đang mở bán", tone: "success" },
  { status: "Closed", label: "Đã đóng bán", tone: "warning" },
  { status: "Confirmed", label: DEPARTURE_STATUS_LABELS.Confirmed, tone: "success" },
  { status: "Running", label: "Đang chạy", tone: "success" },
  { status: "Ended", label: "Đã kết thúc", tone: "neutral" },
  { status: "Cancelled", label: "Đã hủy · Dữ liệu cũ", tone: "danger", omitIfZero: true },
  { status: "Rescheduled", label: "Đã dời lịch · Dữ liệu cũ", tone: "neutral", omitIfZero: true },
];
export const FINANCE_CHECKIN_DEFS: readonly ActivityStatusDef[] = [
  { status: "Pending", label: "Chưa lên xe", tone: "warning" },
  { status: "CheckedIn", label: "Đã lên xe", tone: "success" },
  { status: "Absent", label: "Vắng mặt", tone: "danger" },
];
export const FINANCE_STOCK_RECEIPT_DEFS: readonly ActivityStatusDef[] = [
  { status: "Pending", label: "Chờ duyệt", tone: "warning", priority: true },
  { status: "Returned", label: "Đã trả lại", tone: "danger", priority: true },
  { status: "Draft", label: "Nháp", tone: "neutral" },
  { status: "Posted", label: "Đã nhập kho", tone: "success" },
];

export function normalizeActivityCounts(
  entries: readonly { status: string; count: number; amount?: string }[],
  defs: readonly ActivityStatusDef[],
): ActivityStatusItem[] {
  const byStatus = new Map(entries.map((entry) => [entry.status, entry]));
  const known = new Set(defs.map((def) => def.status));
  const ordered = defs.map((def) => {
    const match = byStatus.get(def.status);
    return {
      ...def,
      count: match?.count ?? 0,
      ...(match?.amount !== undefined ? { amount: match.amount } : {}),
    };
  });
  for (const entry of entries) {
    if (!known.has(entry.status)) {
      ordered.push({ status: entry.status, label: entry.status, tone: "neutral", count: entry.count,
        ...(entry.amount !== undefined ? { amount: entry.amount } : {}) });
    }
  }
  return ordered;
}

export function normalizePaymentActivity(entries: FinanceActivity["payments"]): (ActivityStatusItem & { amount: string })[] {
  return normalizeActivityCounts(entries, FINANCE_PAYMENT_DEFS).map((item) => ({
    ...item,
    amount: item.amount ?? "0",
  }));
}

function rangeParams(range: DateRange, extra: Record<string, string> = {}) {
  return new URLSearchParams({ from_date: range.from, to_date: range.to, ...extra });
}
export const dashboardClient = {
  finance: (
    params: { year: number | "all"; group: FinanceGroup; period: FinancePeriod; startMonth: number; months: number; page: number; limit?: number },
    signal?: AbortSignal,
  ) => {
    const period = params.year === "all" ? "year" : params.period;
    const query = new URLSearchParams({ year: String(params.year), group_by: params.group, period, page: String(params.page) });
    if (params.limit !== undefined) {
      query.set("limit", String(params.limit));
    }
    if (period === "month") {
      query.set("start_month", String(params.startMonth));
      query.set("months", String(params.months));
    }
    return request<FinanceReport>(`/api/admin/reports/finance?${query}`, signal);
  },
  revenue: (range: DateRange, groupBy: "day" | "trip", signal?: AbortSignal) =>
    request<RevenueReport>(`/api/admin/reports/revenue?${rangeParams(range, { group_by: groupBy })}`, signal),
  quarterly: (year: number, signal?: AbortSignal) => {
    const query = new URLSearchParams({ year: String(year).padStart(4, "0") });
    return request<QuarterlyRevenueReport>(`/api/admin/reports/revenue/quarterly?${query}`, signal);
  },
  operations: (range: DateRange, signal?: AbortSignal) => request<StaffDashboard>(`/api/staff/dashboard?${rangeParams(range)}`, signal),
  trips: (signal?: AbortSignal) => request<Page<TripSummaryDto>>("/api/staff/trips?page=1&pageSize=50", signal),
};

// ---------- System settings (SYSTEM_SETTINGS; ranges come from the server schema) ----------

export type SettingKey = keyof typeof settingRanges;
export type SettingField = { key: SettingKey; label: string; unit: string; min: number; max: number; help: string };

const SETTING_TEXT: Record<SettingKey, Omit<SettingField, "key" | "min" | "max">> = {
  SEAT_TTL_MINUTES: { label: "Thời gian giữ ghế", unit: "phút", help: "Hóa đơn chưa thanh toán sau thời gian này sẽ hết hạn và ghế được nhả lại." },
  MAX_SEATS_PER_INVOICE: { label: "Số ghế tối đa mỗi hóa đơn", unit: "ghế", help: "Giới hạn số ghế khách chọn trong một lần đặt." },
  LEADER_RATIO: { label: "Số khách cho mỗi Leader", unit: "khách", help: "Số Leader tối thiểu của chuyến = số vé hợp lệ chia cho giá trị này, làm tròn lên." },
};
export const SETTING_FIELDS: readonly SettingField[] = (["SEAT_TTL_MINUTES", "MAX_SEATS_PER_INVOICE", "LEADER_RATIO"] as const)
  .map((key) => ({ key, ...SETTING_TEXT[key], min: settingRanges[key][0], max: settingRanges[key][1] }));
const DEFAULTS: Record<SettingKey, string> = { SEAT_TTL_MINUTES: "15", MAX_SEATS_PER_INVOICE: "10", LEADER_RATIO: "15" };

export type SettingValues = Record<SettingKey, string>;
export type SettingRow = { setting_key: string; setting_value: string; description?: string | null };

export function settingValuesFrom(rows: readonly SettingRow[]): SettingValues {
  const byKey = new Map(rows.map((row) => [row.setting_key, row.setting_value.trim()]));
  return Object.fromEntries(SETTING_FIELDS.map((field) => [field.key, byKey.get(field.key) ?? DEFAULTS[field.key]])) as SettingValues;
}

// Mirrors updateSettingSchema (/^[1-9]\d{0,4}$/) plus the per-key range.
export function validateSetting(field: SettingField, raw: string): string | undefined {
  const value = raw.trim();
  if (!value) return "Vui lòng nhập giá trị.";
  if (!/^\d+$/.test(value)) return "Chỉ nhập số nguyên dương.";
  const number = Number(value);
  if (number < field.min || number > field.max) return `Giá trị phải từ ${field.min} đến ${field.max} ${field.unit}.`;
  return undefined;
}
export function validateSettings(values: SettingValues): Partial<Record<SettingKey, string>> {
  const errors: Partial<Record<SettingKey, string>> = {};
  for (const field of SETTING_FIELDS) {
    const error = validateSetting(field, values[field.key]);
    if (error) errors[field.key] = error;
  }
  return errors;
}
export function changedSettings(saved: SettingValues, draft: SettingValues): SettingKey[] {
  return SETTING_FIELDS.filter((field) => Number(saved[field.key]) !== Number(draft[field.key])).map((field) => field.key);
}
export function minimumLeaders(validTickets: number, leaderRatio: number): number {
  return validTickets <= 0 ? 0 : Math.ceil(validTickets / leaderRatio);
}

export function describeSettingFailure(key: SettingKey, code: string, status: number): string {
  if (status === 409 && key === "LEADER_RATIO") return "Không thể giảm: có chuyến đã xác nhận hoặc đang chạy sẽ thiếu Leader với tỷ lệ mới.";
  if (status === 422) return "Giá trị không hợp lệ.";
  if (status === 403) return "Bạn không có quyền sửa cấu hình.";
  if (status === 401) return "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
  if (status === 404) return "Tham số không còn tồn tại.";
  if (code === "NETWORK_ERROR") return "Mất kết nối. Vui lòng thử lại.";
  return "Chưa lưu được. Vui lòng thử lại.";
}

export const settingsClient = {
  update: (key: SettingKey, value: string, signal?: AbortSignal) =>
    request<SettingRow>(`/api/admin/settings/${key}`, signal, { setting_value: String(Number(value)) }),
};

// ---------- Audit log (GET /api/admin/audit; events are the allowlist in src/server/audit.ts) ----------

export const AUDIT_ACTION_LABELS = {
  SettingChanged: "Đổi cấu hình",
  RoleChanged: "Đổi vai trò",
  AccountStatusChanged: "Khóa / mở khóa tài khoản",
  InternalAccountCreated: "Tạo tài khoản nội bộ",
  InternalAccountUpdated: "Sửa thông tin tài khoản nội bộ",
  InternalAccountDeleted: "Xóa tài khoản nội bộ",
  CustomerAccountDeleted: "Xóa tài khoản khách hàng",
  LeaderAccountCreated: "Tạo tài khoản Leader",
  DepartureStatusChanged: "Đổi trạng thái chuyến",
  DepartureOwnerChanged: "Đổi người phụ trách chuyến",
  FarePolicyChanged: "Cập nhật ưu đãi giá vé",
  DeparturePriceChanged: "Đổi giá riêng của chuyến",
  TripPromotionChanged: "Cập nhật khuyến mãi tuyến",
  VoucherChanged: "Cập nhật phiếu giảm giá",
  TripCreated: "Tạo tuyến",
  TripPriceChanged: "Đổi giá tuyến",
  TripAvailabilityChanged: "Đổi trạng thái mở bán tuyến",
  VehicleStatusChanged: "Đổi trạng thái xe",
  MoneyRecorded: "Ghi nhận tiền",
  StockReceiptChanged: "Cập nhật phiếu nhập kho",
  SupplyItemCreated: "Tạo vật tư",
  SupplierCreated: "Tạo nhà cung cấp",
  SupplierDeleted: "Xóa nhà cung cấp",
  SupplierRestored: "Đưa lại nhà cung cấp vào danh sách",
  SupplyItemUpdated: "Sửa vật tư",
  SupplyItemDeleted: "Xóa vật tư",
  SupplyItemRestored: "Đưa lại vật tư vào danh mục",
  SupplyReceived: "Nhập kho vật tư",
  SupplyIssued: "Cấp vật tư cho chuyến",
  SupplyReturned: "Hoàn nhập vật tư",
} as const;
export type AuditAction = keyof typeof AUDIT_ACTION_LABELS;
export const AUDIT_ACTIONS = Object.keys(AUDIT_ACTION_LABELS) as AuditAction[];

export const AUDIT_TABLE_LABELS = {
  users: "Tài khoản", departures: "Chuyến", trips: "Tuyến", vehicles: "Xe", payments: "Thanh toán", vouchers: "Phiếu giảm giá",
  refunds: "Hoàn tiền", departure_costs: "Chi phí chuyến", vehicle_maintenance: "Bảo dưỡng xe",
  supply_items: "Vật tư", suppliers: "Nhà cung cấp", supply_transactions: "Sổ kho", stock_receipts: "Phiếu nhập kho", system_settings: "Cấu hình",
} as const;
export type AuditTable = keyof typeof AUDIT_TABLE_LABELS;
export const AUDIT_TABLE_FILTERS: readonly AuditTable[] = [
  "users", "departures", "trips", "vehicles", "payments", "supply_items", "suppliers", "supply_transactions", "stock_receipts", "system_settings",
];

const SETTING_LABELS: Record<string, string> = Object.fromEntries(SETTING_FIELDS.map((field) => [field.key, field.label]));

export type AuditEvent = { action: string; record_id?: unknown; [field: string]: unknown };
export type AuditItem = {
  log_id: number; user_id: number | null; action: string; table_name: string; record_id: string;
  actor_name: string; created_at: string; event: AuditEvent | null;
};

export function auditActionLabel(action: string): string {
  return action in AUDIT_ACTION_LABELS ? AUDIT_ACTION_LABELS[action as AuditAction] : action;
}
export function auditObjectLabel(item: Pick<AuditItem, "table_name" | "record_id">): string {
  if (item.table_name === "system_settings") return SETTING_LABELS[item.record_id] ?? item.record_id;
  const table = item.table_name in AUDIT_TABLE_LABELS ? AUDIT_TABLE_LABELS[item.table_name as AuditTable] : item.table_name;
  return `${table} #${item.record_id}`;
}
export function isAutomatic(item: Pick<AuditItem, "event">): boolean {
  return item.event?.source === "cron";
}

const asString = (value: unknown) => (typeof value === "string" ? value : value === undefined || value === null ? "" : String(value));
function label(map: Record<string, string>, value: unknown): string {
  const key = asString(value);
  return map[key] ?? key;
}

export type AuditChange = { before?: string; after?: string; summary: string };

export function describeAuditChange(item: Pick<AuditItem, "action" | "event">): AuditChange {
  const event = item.event;
  if (!event) return { summary: "Không đọc được chi tiết" };
  const pair = (before: string, after: string): AuditChange => ({ before, after, summary: `${before} → ${after}` });
  switch (item.action) {
    case "SettingChanged": {
      const unit = SETTING_FIELDS.find((field) => field.key === event.record_id)?.unit ?? "";
      return pair(`${asString(event.from)} ${unit}`.trim(), `${asString(event.to)} ${unit}`.trim());
    }
    case "RoleChanged":
      return pair(label(ROLE_LABELS, event.from), label(ROLE_LABELS, event.to));
    case "AccountStatusChanged":
      return pair(label(STATUS_LABELS as Record<AccountStatus, string>, event.from), label(STATUS_LABELS as Record<AccountStatus, string>, event.to));
    case "InternalAccountCreated":
    case "InternalAccountDeleted":
      return { summary: `${auditActionLabel(item.action)} · ${label(ROLE_LABELS, event.role)}` };
    case "CustomerAccountDeleted":
      return { summary: auditActionLabel(item.action) };
    case "InternalAccountUpdated": {
      const fields = { email: "Email", full_name: "Họ và tên", phone: "Số điện thoại" };
      const updated = Array.isArray(event.fields) ? event.fields.map((field) => fields[field as keyof typeof fields]).filter(Boolean) : [];
      return { summary: updated.join(", ") || auditActionLabel(item.action) };
    }
    case "DepartureStatusChanged": {
      const change = pair(label(DEPARTURE_STATUS_LABELS, event.from), label(DEPARTURE_STATUS_LABELS, event.to));
      if (event.source !== "cron") return change;
      const reason = event.reason === "sold_out" ? "hết ghế" : "tới hạn chốt bán";
      return { ...change, summary: `${change.summary} (tự động: ${reason})` };
    }
    case "VehicleStatusChanged":
      return pair(label(VEHICLE_STATUS_LABELS, event.from), label(VEHICLE_STATUS_LABELS, event.to));
    case "DepartureOwnerChanged":
      return pair(event.from == null ? "Chưa có" : `Người dùng #${asString(event.from)}`, `Người dùng #${asString(event.to)}`);
    case "DeparturePriceChanged":
      return pair(event.from == null ? "Giá gốc của tuyến" : formatVnd(asString(event.from)),
        event.to == null ? "Giá gốc của tuyến" : formatVnd(asString(event.to)));
    case "TripPriceChanged":
      return pair(formatVnd(asString(event.from)), formatVnd(asString(event.to)));
    case "TripAvailabilityChanged":
      return pair(event.from ? "Đang mở bán" : "Ngừng bán", event.to ? "Đang mở bán" : "Ngừng bán");
    case "TripCreated":
      return { after: formatVnd(asString(event.base_price)), summary: `Giá gốc ${formatVnd(asString(event.base_price))}` };
    case "MoneyRecorded":
      return { after: formatVnd(asString(event.amount)), summary: formatVnd(asString(event.amount)) };
    case "StockReceiptChanged":
      return { summary: label({ created: "Lập phiếu", edited: "Sửa phiếu", submitted: "Gửi duyệt",
        returned: "Trả về bổ sung", posted: "Duyệt nhập kho", deleted: "Xóa phiếu nháp" }, event.change) };
    case "SupplyReceived":
      return { after: `+${formatCount(Number(event.quantity ?? 0))}`, summary: `+${formatCount(Number(event.quantity ?? 0))} · Vật tư #${asString(event.item_id)}` };
    case "SupplyIssued":
      return { after: `-${formatCount(Number(event.quantity ?? 0))}`,
        summary: `-${formatCount(Number(event.quantity ?? 0))} · Vật tư #${asString(event.item_id)} → Chuyến #${asString(event.departure_id)}` };
    case "SupplyReturned":
      return { after: `+${formatCount(Number(event.quantity ?? 0))}`,
        summary: `+${formatCount(Number(event.quantity ?? 0))} · Vật tư #${asString(event.item_id)} từ Chuyến #${asString(event.departure_id)}` };
    default:
      return { summary: "Không có giá trị thay đổi" };
  }
}

export type AuditRange = "1d" | "7d" | "30d" | "all";
export const AUDIT_RANGES: readonly { value: AuditRange; label: string; days: number | null }[] = [
  { value: "1d", label: "24 giờ qua", days: 1 }, { value: "7d", label: "7 ngày gần nhất", days: 7 },
  { value: "30d", label: "30 ngày gần nhất", days: 30 }, { value: "all", label: "Toàn bộ", days: null },
];

export type AuditQuery = {
  page: number; pageSize: number; recordId?: string; userId?: number; action?: AuditAction; table?: AuditTable; range: AuditRange;
};

// The API rejects empty or unknown parameters (strict schema), so only send what is set.
export function auditSearchParams(query: AuditQuery, now: Date): URLSearchParams {
  const params = new URLSearchParams({ page: String(Math.max(1, Math.trunc(query.page) || 1)), pageSize: String(query.pageSize) });
  const record = query.recordId?.trim().replace(/^#/, "");
  if (record && /^[A-Za-z0-9_]{1,40}$/.test(record)) params.set("record_id", record);
  if (query.userId !== undefined) params.set("user_id", String(query.userId));
  if (query.action) params.set("action", query.action);
  if (query.table) params.set("table_name", query.table);
  const days = AUDIT_RANGES.find((range) => range.value === query.range)?.days;
  if (days) params.set("from", new Date(now.getTime() - days * 86_400_000).toISOString());
  return params;
}
export function validRecordId(value: string): boolean {
  const record = value.trim().replace(/^#/, "");
  return record === "" || /^[A-Za-z0-9_]{1,40}$/.test(record);
}

export type AuditPage = { items: AuditItem[]; pagination: Page<unknown>["pagination"] };
export type StaffAccount = { user_id: number; full_name: string; role: Role };

export type AuditActorLookup = {
  items: StaffAccount[];
  totalItems: number;
  truncated: boolean;
};

export function parseAuditUserId(raw: string): { value?: number; valid: boolean } {
  const normalized = raw.trim().replace(/^#/, "");
  if (!normalized) return { valid: true };
  if (!/^\d+$/.test(normalized)) return { valid: false };
  const parsed = Number(normalized);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 2_147_483_647) return { valid: false };
  return { valid: true, value: parsed };
}

export const auditClient = {
  list: (query: AuditQuery, now: Date, signal?: AbortSignal) => request<AuditPage>(`/api/admin/audit?${auditSearchParams(query, now)}`, signal),
  // Look up accounts across all roles (including Customers who were previously staff) with pagination and optional search.
  actors: async (options?: { q?: string; maxPages?: number }, signal?: AbortSignal): Promise<AuditActorLookup> => {
    const params = new URLSearchParams({ page: "1", pageSize: "50" });
    const q = options?.q?.trim();
    if (q) params.set("q", q.slice(0, 100));
    const first = await request<Page<StaffAccount>>(`/api/admin/users?${params}`, signal);
    const maxPages = Math.max(1, options?.maxPages ?? 10);
    const totalPages = Math.max(1, first.pagination.totalPages);
    const limit = Math.min(totalPages, maxPages);
    const items = [...first.items];
    for (let page = 2; page <= limit; page += 1) {
      const nextParams = new URLSearchParams(params);
      nextParams.set("page", String(page));
      const next = await request<Page<StaffAccount>>(`/api/admin/users?${nextParams}`, signal);
      items.push(...next.items);
    }
    return {
      items: items.sort((a, b) => a.full_name.localeCompare(b.full_name, "vi")),
      totalItems: first.pagination.totalItems,
      truncated: totalPages > limit,
    };
  },
  count: async (query: Omit<AuditQuery, "page" | "pageSize">, now: Date, signal?: AbortSignal) =>
    (await request<AuditPage>(`/api/admin/audit?${auditSearchParams({ ...query, page: 1, pageSize: 1 }, now)}`, signal)).pagination.totalItems,
};
