"use client";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { MasterDetailSplit, useMasterColumnWidths } from "@/components/ui/master-detail-split";
import { openRecordFromRow, recordRowClass } from "@/components/ui/record-activation";
import Link from "next/link";
import { useSession } from "next-auth/react";
import {
  FileClock,
  FileSpreadsheet,
  RefreshCw,
  Search,
  ShieldCheck,
  Ticket,
  Users,
} from "lucide-react";
import { formatVnd } from "@/lib/catalog-client";
import { formatVietnamTimestamp } from "@/lib/vietnam-time";
import { VietnamTimeCell } from "@/components/ui/vietnam-time-cell";
import { BookingClientError } from "@/lib/booking-client";
import { fetchRouteManagerOptions } from "@/lib/customer-account-ui";
import { useResource } from "@/components/staff-ops/shared";
import { filterControlClass, filterToolbarClass } from "@/components/ui/filter-toolbar";
import type { Page } from "@/schemas/catalog";
import type { CustomerDetailDto, CustomerSummaryDto } from "@/schemas/customer";
import {
  clampPageNumber,
  fetchStaffCustomerDetail,
  fetchStaffCustomersPage,
  invoiceManagementReadScope,
  mapCustomerDetailToManagedInvoices,
  type InvoiceManagementSource,
  type ManagedCheckInStatus,
  type ManagedInvoiceStatus,
  type ManagedInvoiceView,
  type ManagedTicketStatus,
} from "@/lib/invoice-management-ui";
import {
  useInvoiceManagement,
  type InvoiceManagementPhase,
} from "./use-invoice-management";
import {
  CheckInStatusBadge,
  InvoiceDetailPanel,
  InvoiceStatusBadge,
  TicketStatusBadge,
} from "./invoice-detail-dialog";
import { cn } from "@/lib/utils";

const focusBlue = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2458A6]";
const controlClass = filterControlClass;
const recordButtonClass =
  "text-left font-semibold text-[#2458A6] underline-offset-4 hover:text-[#1A4280] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2458A6] focus-visible:underline";

const secondaryButtonClass =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-[6px] border border-[#D8E2EF] bg-white px-4 text-sm font-semibold text-[#263449] transition-colors hover:bg-[#E8EEF8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2458A6] disabled:bg-[#F3F6FB] disabled:text-[#5C636A]";
const brandButtonClass =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-[6px] bg-[#2458A6] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1A4280] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2458A6] disabled:bg-[#D8E2EF] disabled:text-[#5C636A]";
const primaryYellowButtonClass =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-[6px] bg-[#FEBB02] px-4 text-sm font-bold text-black transition-colors hover:bg-[#E5A800] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2458A6] disabled:bg-[#D8E2EF] disabled:text-[#5C636A]";

type WorkspaceTab = "invoices" | "tickets" | "customers";

export type CustomerDirectorySource = {
  listCustomers: (
    params: { page: number; q?: string },
    signal: AbortSignal,
  ) => Promise<Page<CustomerSummaryDto>>;
  readCustomer: (customerId: number, signal: AbortSignal) => Promise<CustomerDetailDto>;
};

const defaultCustomerSource: CustomerDirectorySource = {
  listCustomers: fetchStaffCustomersPage,
  readCustomer: fetchStaffCustomerDetail,
};

function PhaseNotice({
  phase,
  hasModal,
  onRetry,
  onOpenCustomerLookup,
}: {
  phase: InvoiceManagementPhase;
  hasModal: boolean;
  onRetry: () => void;
  onOpenCustomerLookup?: () => void;
}) {
  if (phase === "ready") return null;

  if (phase === "auth-loading" || phase === "loading") {
    return (
      <p role="status" className="py-12 text-center text-sm text-[#3D4E66]">
        {phase === "auth-loading"
          ? "Đang kiểm tra phiên đăng nhập…"
          : "Đang tải danh sách hóa đơn và vé…"}
      </p>
    );
  }

  if (phase === "sign-in") {
    return (
      <div className="space-y-4 rounded-[8px] border border-[#D8E2EF] bg-white p-8 text-center">
        <p className="text-sm text-[#263449]">
          Vui lòng đăng nhập cổng nội bộ để xem danh sách hóa đơn và tra cứu vé.
        </p>
        <Link
          href={`/staff/login?callbackUrl=${encodeURIComponent("/staff/invoices")}`}
          className={hasModal ? secondaryButtonClass : primaryYellowButtonClass}
        >
          Đăng nhập nội bộ
        </Link>
      </div>
    );
  }

  if (phase === "forbidden") {
    return (
      <div
        role="alert"
        className="space-y-3 rounded-[8px] border border-[#D8E2EF] bg-white p-8 text-center"
      >
        <ShieldCheck aria-hidden="true" className="mx-auto size-8 text-[#3D4E66]" />
        <h2 className="text-base font-bold text-[#263449]">
          Bạn không có quyền truy cập màn hình quản lý hóa đơn
        </h2>
        <p className="mx-auto max-w-md text-sm leading-6 text-[#3D4E66]">
          Chỉ Quản lý Tuyến (đối với hóa đơn được giao phụ trách) và Quản trị viên mới được xem thông tin hóa đơn và vé tại đây.
        </p>
      </div>
    );
  }

  if (phase === "error") {
    return (
      <div
        role="alert"
        className="space-y-4 rounded-[8px] border border-[#D8E2EF] bg-white p-8 text-center"
      >
        <p className="text-sm font-semibold text-[#C62828]">
          Không thể tải danh sách hóa đơn và vé lúc này. Dữ liệu cũ đã được ẩn để tránh nhầm lẫn.
        </p>
        <button type="button" onClick={onRetry} className={secondaryButtonClass}>
          Thử tải lại
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-[8px] border border-[#D8E2EF] bg-white p-8 text-center">
      <FileClock aria-hidden="true" className="mx-auto size-9 text-[#3D4E66]" />
      <h2 className="text-base font-bold text-[#263449]">
        Danh sách hóa đơn tổng hợp chưa sẵn sàng
      </h2>
      <p className="mx-auto max-w-lg text-sm leading-6 text-[#3D4E66]">
        Dịch vụ tra cứu hóa đơn và vé tổng hợp theo chuyến hiện chưa được kết nối. Màn hình không hiển thị hóa đơn mẫu để đảm bảo tính chính xác của dữ liệu tài chính và vận hành.
      </p>
      {onOpenCustomerLookup && (
        <div className="pt-2">
          <button
            type="button"
            onClick={onOpenCustomerLookup}
            className={secondaryButtonClass}
          >
            Chuyển sang tra cứu lịch sử đặt vé theo khách hàng
          </button>
        </div>
      )}
    </div>
  );
}

export function InvoiceManagementWorkspace({
  source,
  customerSource = defaultCustomerSource,
}: {
  source?: InvoiceManagementSource;
  customerSource?: CustomerDirectorySource;
}) {
  const session = useSession();
  const scope = invoiceManagementReadScope(session.status, session.data?.user);
  return (
    <InvoiceManagementWorkspaceInner
      key={`${session.status}:${scope}`}
      source={source}
      customerSource={customerSource}
    />
  );
}

function InvoiceManagementWorkspaceInner({
  source,
  customerSource,
}: {
  source?: InvoiceManagementSource;
  customerSource: CustomerDirectorySource;
}) {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("invoices");
  const detailTrigger = useRef<HTMLElement | null>(null);
  const savedScrollYRef = useRef<number | null>(null);
  const [lastOpenedInvoiceId, setLastOpenedInvoiceId] = useState<number | null>(null);

  // Applied M01 query
  const [query, setQuery] = useState<{
    page: number;
    q: string;
    invoiceStatus: "all" | ManagedInvoiceStatus;
    ticketStatus: "all" | ManagedTicketStatus;
    checkInStatus: "all" | ManagedCheckInStatus;
    departureId: number | null;
    responsibleUserId: number | null;
  }>({
    page: 1,
    q: "",
    invoiceStatus: "all",
    ticketStatus: "all",
    checkInStatus: "all",
    departureId: null,
    responsibleUserId: null,
  });

  // Draft controls before clicking "Áp dụng bộ lọc"
  const [qDraft, setQDraft] = useState("");
  const [invoiceStatusDraft, setInvoiceStatusDraft] = useState<"all" | ManagedInvoiceStatus>("all");
  const [ticketStatusDraft, setTicketStatusDraft] = useState<"all" | ManagedTicketStatus>("all");
  const [checkInStatusDraft, setCheckInStatusDraft] = useState<"all" | ManagedCheckInStatus>("all");
  const [departureDraft, setDepartureDraft] = useState<number | "all">("all");
  const [responsibleDraft, setResponsibleDraft] = useState<number | "all">("all");

  const [selectedModal, setSelectedModal] = useState<{
    invoiceId: number;
    preview: ManagedInvoiceView | null;
  } | null>(null);
  const [detailRevision, setDetailRevision] = useState(0);
  const [detailState, setDetailState] = useState<{
    invoiceId: number;
    status: "loading" | "ready" | "error";
    invoice?: ManagedInvoiceView;
    errorMessage?: string;
  } | null>(null);

  const read = useInvoiceManagement(source, query);
  const { capabilities, data } = read;
  const totalPages = activeTab === "tickets" ? data?.ticketTotalPages : data?.invoiceTotalPages;

  // Clamp page if totalPages shrank
  if (totalPages !== undefined && activeTab !== "customers" && query.page > Math.max(1, totalPages)) {
    const clamped = clampPageNumber(query.page, totalPages);
    setQuery((prev) => ({ ...prev, page: clamped }));
    setSelectedModal(null);
  }

  // Customer tab state (connected to /api/staff/customers)
  const [customerSearchDraft, setCustomerSearchDraft] = useState("");
  const [customerAppliedQuery, setCustomerAppliedQuery] = useState({ page: 1, q: "" });
  const [customerPageState, setCustomerPageState] = useState<{
    status: "idle" | "loading" | "ready" | "error";
    data?: Page<CustomerSummaryDto>;
  }>({ status: "idle" });

  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(null);
  const invoiceColumns = useMasterColumnWidths({ invoice: 98, booked: 150, paid: 150 });
  const ticketColumns = useMasterColumnWidths({ departure: 150, boarded: 150 });
  const historyColumns = useMasterColumnWidths({ invoice: 98, booked: 150, paid: 150 });
  const [customerDetailState, setCustomerDetailState] = useState<{
    status: "idle" | "loading" | "ready" | "error";
    detail?: CustomerDetailDto;
    invoices?: ManagedInvoiceView[];
  }>({ status: "idle" });

  useEffect(() => {
    if (activeTab !== "customers" || !capabilities.canAccessWorkspace) return;
    const controller = new AbortController();

    async function loadCustomers() {
      setCustomerPageState({ status: "loading" });
      try {
        const res = await customerSource.listCustomers(
          { page: customerAppliedQuery.page, q: customerAppliedQuery.q },
          controller.signal,
        );
        if (!controller.signal.aborted) {
          setCustomerPageState({ status: "ready", data: res });
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        if (err instanceof BookingClientError && err.status === 401) {
          setCustomerPageState({ status: "error" });
          return;
        }
        setCustomerPageState({ status: "error" });
      }
    }

    void loadCustomers();
    return () => controller.abort();
  }, [activeTab, capabilities.canAccessWorkspace, customerAppliedQuery, customerSource]);

  useEffect(() => {
    if (activeTab !== "customers" || !selectedCustomerId || !capabilities.canAccessWorkspace) return;
    const controller = new AbortController();

    async function loadCustomerBookings() {
      setCustomerDetailState({ status: "loading" });
      try {
        const detail = await customerSource.readCustomer(selectedCustomerId!, controller.signal);
        if (!controller.signal.aborted) {
          setCustomerDetailState({
            status: "ready",
            detail,
            invoices: mapCustomerDetailToManagedInvoices(detail),
          });
        }
      } catch {
        if (!controller.signal.aborted) {
          setCustomerDetailState({ status: "error" });
        }
      }
    }

    void loadCustomerBookings();
    return () => controller.abort();
  }, [activeTab, selectedCustomerId, capabilities.canAccessWorkspace, customerSource]);

  const detailFetchInvoiceId = source?.readInvoiceDetail ? selectedModal?.invoiceId ?? null : null;

  useEffect(() => {
    if (!detailFetchInvoiceId || !source?.readInvoiceDetail) return;
    const controller = new AbortController();

    async function loadInvoiceDetail() {
      setDetailState({ invoiceId: detailFetchInvoiceId!, status: "loading" });
      try {
        const detail = await source!.readInvoiceDetail!(detailFetchInvoiceId!, controller.signal);
        if (!controller.signal.aborted) {
          setDetailState({ invoiceId: detailFetchInvoiceId!, status: "ready", invoice: detail });
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        const errorMessage =
          err instanceof BookingClientError && err.status === 404
            ? "Không tìm thấy hoặc bạn chỉ xem được chi tiết các hóa đơn do mình đứng tên phụ trách."
            : "Không thể tải chi tiết hóa đơn và danh sách vé lúc này.";
        setDetailState({
          invoiceId: detailFetchInvoiceId!,
          status: "error",
          errorMessage,
        });
      }
    }

    void loadInvoiceDetail();
    return () => controller.abort();
  }, [detailFetchInvoiceId, detailRevision, source]);

  function openInvoiceDetail(invoiceId: number, preview: ManagedInvoiceView | null = null) {
    if (selectedModal?.invoiceId === invoiceId) return;
    if (selectedModal === null) savedScrollYRef.current = window.scrollY;
    detailTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDetailState(null);
    setLastOpenedInvoiceId(invoiceId);
    setSelectedModal({ invoiceId, preview });
  }

  function closeInvoiceDetail(restoreFocus = true) {
    const trigger = detailTrigger.current;
    const scrollY = savedScrollYRef.current;
    detailTrigger.current = null;
    savedScrollYRef.current = null;
    setDetailState(null);
    setSelectedModal(null);
    if (typeof window !== "undefined" && window.matchMedia("(min-width: 80rem)").matches) {
      setLastOpenedInvoiceId(null);
    }
    if (restoreFocus) {
      requestAnimationFrame(() => {
        if (scrollY !== null) window.scrollTo(0, scrollY);
        trigger?.focus({ preventScroll: true });
      });
    }
  }

  const isDetailLoading =
    detailFetchInvoiceId !== null &&
    (!detailState ||
      detailState.invoiceId !== selectedModal?.invoiceId ||
      detailState.status === "loading");

  const hasOpenModal = selectedModal !== null;
  const highlightedInvoiceId = selectedModal?.invoiceId ?? lastOpenedInvoiceId;
  const managers = useResource(capabilities.canFilterByResponsibleStaff && activeTab === "invoices"
    ? `invoice-managers:${read.identityKey}` : null, () => fetchRouteManagerOptions());
  const staffOptions = managers.data ?? [];
  const canFilterM01 = !!source && (read.phase === "ready" || read.phase === "error");

  function handleApplyM01Filter(event: FormEvent) {
    event.preventDefault();
    if (!canFilterM01) return;
    setSelectedModal(null);
    setLastOpenedInvoiceId(null);
    setQuery({
      page: 1,
      q: qDraft.trim(),
      invoiceStatus: invoiceStatusDraft,
      ticketStatus: ticketStatusDraft,
      checkInStatus: checkInStatusDraft,
      departureId: departureDraft === "all" ? null : departureDraft,
      responsibleUserId:
        capabilities.canFilterByResponsibleStaff &&
        activeTab === "invoices" &&
        responsibleDraft !== "all"
          ? responsibleDraft
          : null,
    });
  }

  function handleResetM01Filters() {
    setQDraft("");
    setInvoiceStatusDraft("all");
    setTicketStatusDraft("all");
    setCheckInStatusDraft("all");
    setDepartureDraft("all");
    setResponsibleDraft("all");
    setSelectedModal(null);
    setLastOpenedInvoiceId(null);
    setQuery({
      page: 1,
      q: "",
      invoiceStatus: "all",
      ticketStatus: "all",
      checkInStatus: "all",
      departureId: null,
      responsibleUserId: null,
    });
  }

  function handleJumpToDeparture(departureId: number) {
    setLastOpenedInvoiceId(null);
    setDepartureDraft(departureId);
    setQuery((prev) => ({ ...prev, page: 1, departureId }));
  }

  function handleJumpToCustomer(customerId: number, customerName: string) {
    closeInvoiceDetail(false);
    setLastOpenedInvoiceId(null);
    setActiveTab("customers");
    setCustomerSearchDraft(customerName);
    setCustomerAppliedQuery({ page: 1, q: customerName });
    setSelectedCustomerId(customerId);
  }

  function handleCustomerFilterSubmit(event: FormEvent) {
    event.preventDefault();
    closeInvoiceDetail(false);
    setSelectedCustomerId(null);
    setCustomerDetailState({ status: "idle" });
    setCustomerAppliedQuery({ page: 1, q: customerSearchDraft.trim() });
  }

  const detail = selectedModal && (
    <InvoiceDetailPanel
      key={`${read.identityKey}:${selectedModal.invoiceId}`}
      invoiceId={selectedModal.invoiceId}
      invoice={
        detailState?.invoiceId === selectedModal.invoiceId && detailState.status === "ready"
          ? (detailState.invoice ?? selectedModal.preview)
          : selectedModal.preview
      }
      loading={isDetailLoading}
      error={
        !isDetailLoading &&
        detailState?.invoiceId === selectedModal.invoiceId &&
        detailState.status === "error"
          ? (detailState.errorMessage ?? "Không thể tải chi tiết hóa đơn.")
          : null
      }
      onRetry={() => setDetailRevision((value) => value + 1)}
      onClose={() => closeInvoiceDetail()}
      onSelectDeparture={depId => {
        closeInvoiceDetail(false);
        setActiveTab("invoices");
        handleJumpToDeparture(depId);
      }}
      onSelectCustomer={handleJumpToCustomer}
    />
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className={cn("flex flex-wrap items-center justify-between gap-3 print:hidden", hasOpenModal && "hidden xl:flex")}>
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#263449]">Hóa đơn và vé</h1>
          <p className="mt-1 text-sm text-[#3D4E66]">
            Tra cứu trạng thái thanh toán, vé hành khách và lịch sử đặt vé theo từng chuyến.
          </p>
        </div>

        <button
          type="button"
          disabled={
            activeTab === "customers"
              ? customerPageState.status === "loading"
              : !source || read.phase !== "ready"
          }
          onClick={() => {
            if (activeTab === "customers") {
              setCustomerAppliedQuery((prev) => ({ ...prev }));
            } else {
              read.refresh();
            }
          }}
          className={secondaryButtonClass}
        >
          <RefreshCw aria-hidden="true" className="size-4 text-[#2458A6]" />
          Làm mới
        </button>
      </div>


      {/* Check top-level auth/forbidden state before showing tabs */}
      {(read.phase === "auth-loading" ||
        read.phase === "sign-in" ||
        read.phase === "forbidden") && (
        <PhaseNotice
          phase={read.phase}
          hasModal={hasOpenModal}
          onRetry={read.refresh}
        />
      )}

      {capabilities.canAccessWorkspace &&
        read.phase !== "auth-loading" &&
        read.phase !== "sign-in" &&
        read.phase !== "forbidden" && (
          <Tabs value={activeTab} onValueChange={value => {
            closeInvoiceDetail(false);
            setLastOpenedInvoiceId(null);
            setActiveTab(value as WorkspaceTab);
            setQuery(prev => ({ ...prev, page: 1 }));
          }}>
            <div className={cn("print:hidden", hasOpenModal && "hidden xl:block")}>
              <TabsList tone="backoffice" aria-label="Chế độ tra cứu hóa đơn và vé">
                <TabsTrigger tone="backoffice" value="invoices"><FileSpreadsheet aria-hidden />Hóa đơn</TabsTrigger>
                <TabsTrigger tone="backoffice" value="tickets"><Ticket aria-hidden />Tra cứu vé</TabsTrigger>
                <TabsTrigger tone="backoffice" value="customers"><Users aria-hidden />Theo khách hàng</TabsTrigger>
              </TabsList>
            </div>
            <TabsContent key={activeTab} value={activeTab} className="space-y-4">
            {/* M01 TABS: INVOICES & TICKETS */}
            {(activeTab === "invoices" || activeTab === "tickets") && (
              <>
                <form
                  onSubmit={handleApplyM01Filter}
                  className={cn(filterToolbarClass, "space-y-3 print:hidden", hasOpenModal && "hidden xl:block")}
                >
                  <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-[minmax(0,1.45fr)_repeat(3,minmax(0,1fr))_auto]">
                    <div className="flex min-w-0 flex-col justify-between gap-1.5">
                      <label htmlFor="m01-search" className="text-sm font-semibold">
                        {activeTab === "invoices" ? "Tìm hóa đơn" : "Tìm vé"}
                      </label>
                      <input
                        id="m01-search"
                        type="search"
                        value={qDraft}
                        maxLength={100}
                        disabled={!canFilterM01}
                        placeholder={activeTab === "invoices" ? "Mã thanh toán, tên, số điện thoại" : "Mã vé, tên, số điện thoại"}
                        onChange={(e) => setQDraft(e.target.value)}
                        className={`${controlClass} w-full`}
                      />
                    </div>

                    <div className="flex min-w-0 flex-col justify-between gap-1.5">
                      <label htmlFor="m01-departure" className="text-sm font-semibold">
                        Chuyến khởi hành
                      </label>
                      <select
                        id="m01-departure"
                        value={departureDraft === "all" ? "all" : String(departureDraft)}
                        disabled={!canFilterM01}
                        onChange={(e) =>
                          setDepartureDraft(
                            e.target.value === "all" ? "all" : Number(e.target.value),
                          )
                        }
                        className={`${controlClass} w-full`}
                      >
                        <option value="all">Tất cả chuyến</option>
                        {departureDraft !== "all" &&
                          !(data?.departures ?? []).some(
                            (dep) => dep.departureId === departureDraft,
                          ) && (
                            <option value={String(departureDraft)}>
                              Chuyến #{departureDraft}
                            </option>
                          )}
                        {(data?.departures ?? []).map((dep) => (
                          <option key={dep.departureId} value={String(dep.departureId)}>
                            #{dep.departureId} · {dep.tripName} ({formatVietnamTimestamp(dep.departureAt)})
                          </option>
                        ))}
                      </select>
                    </div>

                    {activeTab === "invoices" ? (
                      <>
                        <div className="flex min-w-0 flex-col justify-between gap-1.5">
                          <label htmlFor="m01-invoice-status" className="text-sm font-semibold">
                            Thanh toán
                          </label>
                          <select
                            id="m01-invoice-status"
                            value={invoiceStatusDraft}
                            disabled={!canFilterM01}
                            onChange={(e) =>
                              setInvoiceStatusDraft(
                                e.target.value as "all" | ManagedInvoiceStatus,
                              )
                            }
                            className={`${controlClass} w-full`}
                          >
                            <option value="all">Tất cả trạng thái</option>
                            <option value="Paid">Đã thanh toán</option>
                            <option value="Pending">Chờ thanh toán</option>
                            <option value="Expired">Hết hạn giữ ghế</option>
                          </select>
                        </div>

                        {capabilities.canFilterByResponsibleStaff ? (
                          <div className="flex min-w-0 flex-col justify-between gap-1.5">
                            <label htmlFor="m01-responsible-staff" className="text-sm font-semibold">
                              Nhân viên phụ trách
                            </label>
                            <select
                              id="m01-responsible-staff"
                              value={String(responsibleDraft)}
                              disabled={!canFilterM01 || managers.loading || !!managers.error}
                              onChange={(e) =>
                                setResponsibleDraft(
                                  e.target.value === "all" ? "all" : Number(e.target.value),
                                )
                              }
                              className={`${controlClass} w-full`}
                            >
                              <option value="all">
                                {managers.loading ? "Đang tải nhân viên…" : "Tất cả nhân viên"}
                              </option>
                              {staffOptions.map((staff) => (
                                <option key={staff.user_id} value={String(staff.user_id)}>
                                  {staff.full_name}
                                </option>
                              ))}
                            </select>
                            {managers.error && <button type="button" onClick={managers.reload} className="text-left text-xs font-semibold underline">Tải lại danh sách nhân viên</button>}
                          </div>
                        ) : (
                          <div className="flex min-w-0 flex-col justify-between gap-1.5">
                            <p className="flex min-h-11 items-center text-xs text-[#5C636A]">
                              Hóa đơn bạn phụ trách
                            </p>
                          </div>
                        )}
                      </>
                    ) : (
                      <>
                        <div className="flex min-w-0 flex-col justify-between gap-1.5">
                          <label htmlFor="m01-ticket-status" className="text-sm font-semibold">
                            Trạng thái vé
                          </label>
                          <select
                            id="m01-ticket-status"
                            value={ticketStatusDraft}
                            disabled={!canFilterM01}
                            onChange={(e) =>
                              setTicketStatusDraft(
                                e.target.value as "all" | ManagedTicketStatus,
                              )
                            }
                            className={`${controlClass} w-full`}
                          >
                            <option value="all">Tất cả trạng thái vé</option>
                            <option value="Valid">Vé hợp lệ</option>
                            <option value="Pending">Giữ ghế · chờ thanh toán</option>
                            <option value="Cancelled">Không còn hiệu lực</option>
                          </select>
                        </div>

                        <div className="flex min-w-0 flex-col justify-between gap-1.5">
                          <label htmlFor="m01-checkin-status" className="text-sm font-semibold">
                            Lên xe
                          </label>
                          <select
                            id="m01-checkin-status"
                            value={checkInStatusDraft}
                            disabled={!canFilterM01}
                            onChange={(e) =>
                              setCheckInStatusDraft(
                                e.target.value as "all" | ManagedCheckInStatus,
                              )
                            }
                            className={`${controlClass} w-full`}
                          >
                            <option value="all">Tất cả trạng thái điểm danh</option>
                            <option value="Pending">Chưa lên xe</option>
                            <option value="CheckedIn">Đã lên xe</option>
                            <option value="Absent">Vắng mặt</option>
                          </select>
                        </div>
                      </>
                    )}
                    <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-4 xl:col-span-1 xl:flex-nowrap">
                      <button
                        type="submit"
                        disabled={!canFilterM01}
                        className={primaryYellowButtonClass}
                      >
                        <Search aria-hidden="true" className="size-4" />
                        Lọc
                      </button>
                      <button
                        type="button"
                        disabled={!canFilterM01}
                        onClick={handleResetM01Filters}
                        className={cn(secondaryButtonClass, "whitespace-nowrap")}
                      >
                        Xóa lọc
                      </button>
                    </div>
                  </div>
                </form>

                <MasterDetailSplit detail={detail} onClose={() => closeInvoiceDetail()}>
                <PhaseNotice
                  phase={read.phase}
                  hasModal={hasOpenModal}
                  onRetry={read.refresh}
                  onOpenCustomerLookup={() => setActiveTab("customers")}
                />

                {read.phase === "ready" && data && (
                  <>
                    {activeTab === "invoices" ? (
                      <section aria-label="Danh sách hóa đơn" className="rounded-[8px] border border-[#D8E2EF] bg-white">
                        <div className="flex items-baseline justify-between gap-2 rounded-t-[8px] bg-[#E8EEF8] px-3 py-3 text-[#1A4280]">
                          <h2 className="text-sm font-bold">Danh sách hóa đơn</h2>
                          <p role="status" className="text-xs font-medium tabular-nums text-[#3D4E66]">{data.totalInvoices} hóa đơn</p>
                        </div>

                        {data.invoices.length > 0 ? (
                          <div
                            role="region"
                            aria-label="Bảng danh sách hóa đơn"
                            tabIndex={0}
                            className={`relative overflow-x-auto rounded-b-[8px] border-t border-[#D8E2EF] ${focusBlue}`}
                          >
                            <table className="w-full table-fixed border-separate border-spacing-0 text-sm [&_tbody_tr:not(:last-child)>*]:border-b [&_tbody_tr>*]:border-[#E8EEF8]"
                              style={hasOpenModal ? undefined : { minWidth: 970 + invoiceColumns.addedWidth }}>
                              <caption className="sr-only">
                                Danh sách hóa đơn, mốc đặt vé, mốc thanh toán, khách và trạng thái
                              </caption>
                              <colgroup>
                                <col className={hasOpenModal ? "w-[4.55rem] 2xl:w-[4.95rem]" : undefined}
                                  style={hasOpenModal ? undefined : { width: invoiceColumns.widths.invoice }} />
                                {!hasOpenModal && <col className="w-28" />}
                                <col className={hasOpenModal ? "w-[4.65rem] 2xl:w-[5rem]" : undefined}
                                  style={hasOpenModal ? undefined : { width: invoiceColumns.widths.booked }} />
                                <col className={hasOpenModal ? "w-[4.65rem] 2xl:w-[5rem]" : undefined}
                                  style={hasOpenModal ? undefined : { width: invoiceColumns.widths.paid }} />
                                {!hasOpenModal && <col className="w-[14%]" />}
                                <col />
                                <col className={hasOpenModal ? "w-[5.25rem] 2xl:w-[6rem]" : "w-24"} />
                                <col className={hasOpenModal ? "w-[5.75rem] 2xl:w-[6.75rem]" : "w-28"} />
                              </colgroup>
                              <thead className="bg-[#1A4280] text-left text-white">
                                <tr>
                                  <th scope="col" className="sticky left-0 z-20 border-b border-r border-[#2E5CA5] bg-[#1A4280] px-1.5 py-2.5 text-xs font-semibold 2xl:px-2">
                                    Hóa đơn
                                    {!hasOpenModal && invoiceColumns.handle("invoice", "Hóa đơn")}
                                  </th>
                                  {!hasOpenModal && <th scope="col" className="border-b border-[#163669] px-2 py-2.5 text-xs font-semibold">Mã thanh toán</th>}
                                  <th scope="col" className="relative border-b border-[#163669] px-1 py-2.5 pr-4 text-xs font-semibold 2xl:pl-1.5">
                                    Đặt lúc
                                    {!hasOpenModal && invoiceColumns.handle("booked", "Đặt lúc")}
                                  </th>
                                  <th
                                    scope="col"
                                    title="Thời điểm hệ thống ghi nhận giao dịch thành công đầu tiên (giờ Việt Nam)"
                                    className="relative border-b border-[#163669] px-1 py-2.5 pr-4 text-xs font-semibold 2xl:pl-1.5"
                                  >
                                    Thanh toán lúc
                                    {!hasOpenModal && invoiceColumns.handle("paid", "Thanh toán lúc")}
                                  </th>
                                  <th scope="col" className="border-b border-[#163669] px-1.5 py-2.5 text-xs font-semibold 2xl:px-2.5">
                                    {hasOpenModal ? "Khách & chuyến" : "Khách hàng"}
                                  </th>
                                  {!hasOpenModal && <th scope="col" className="border-b border-[#163669] px-2 py-2.5 text-xs font-semibold">Chuyến</th>}
                                  <th scope="col" className="border-b border-[#163669] px-1 py-2.5 text-right text-xs font-semibold 2xl:px-1.5">
                                    Tổng tiền
                                  </th>
                                  <th scope="col" className="border-b border-[#163669] px-1 py-2.5 text-center text-xs font-semibold 2xl:px-1.5">
                                    Trạng thái
                                  </th>
                                </tr>
                              </thead>
                              <tbody>
                                {data.invoices.map((invoice) => {
                                  const isOpen = invoice.invoiceId === selectedModal?.invoiceId;
                                  const isHighlighted = invoice.invoiceId === highlightedInvoiceId;
                                  return (
                                    <tr key={invoice.invoiceId}
                                      data-highlighted={isHighlighted ? "true" : undefined}
                                      className={cn(
                                        "group",
                                        recordRowClass,
                                        isHighlighted
                                          ? "bg-[#E8EEF8] hover:bg-[#E8EEF8] focus-within:bg-[#E8EEF8]"
                                          : "bg-white even:bg-[#F7FAFE] hover:bg-[#EEF4FC] focus-within:bg-[#EEF4FC]",
                                      )}
                                      onClick={openRecordFromRow}>
                                      <th
                                        scope="row"
                                        className="sticky left-0 z-10 border-r border-[#E8EEF8] bg-inherit px-1.5 py-2.5 text-left align-top font-normal 2xl:px-2"
                                      >
                                        <button type="button" data-record className={recordButtonClass + " font-mono"}
                                          onClick={() => openInvoiceDetail(invoice.invoiceId, invoice)}
                                          aria-current={isOpen ? "true" : undefined}
                                          aria-label={`Xem hóa đơn #${invoice.invoiceId}`}>
                                          #{invoice.invoiceId}
                                        </button>
                                        {hasOpenModal && invoice.paymentCode && (
                                          <p className="mt-0.5 wrap-anywhere font-mono text-xs text-[#3D4E66]">
                                            {invoice.paymentCode}
                                          </p>
                                        )}
                                      </th>
                                      {!hasOpenModal && <td className="wrap-anywhere px-2 py-2.5 align-top font-mono text-xs text-[#3D4E66]">
                                        {invoice.paymentCode ?? "—"}
                                      </td>}
                                      <td className="px-1 py-2.5 align-top 2xl:px-1.5">
                                        <VietnamTimeCell iso={invoice.createdAt} emphasize className={hasOpenModal ? undefined : "flex-nowrap"} />
                                      </td>
                                      <td className="px-1 py-2.5 align-top 2xl:px-1.5">
                                        {invoice.status === "Paid" && invoice.paidAt ? (
                                          <VietnamTimeCell iso={invoice.paidAt} className={hasOpenModal ? undefined : "flex-nowrap"} />
                                        ) : (
                                          <span className="text-xs tabular-nums text-[#3D4E66]">—</span>
                                        )}
                                      </td>
                                      <td className="wrap-anywhere px-1.5 py-2.5 align-top 2xl:px-2.5">
                                        <p className="text-xs font-semibold text-[#263449] 2xl:text-sm">{invoice.customerName}</p>
                                        {hasOpenModal && <>
                                          <p className="mt-0.5 text-xs font-medium text-[#263449]">{invoice.tripName}</p>
                                          <p className="mt-0.5 text-xs tabular-nums text-[#3D4E66]">Chuyến #{invoice.departureId}</p>
                                        </>}
                                      </td>
                                      {!hasOpenModal && <td className="wrap-anywhere px-2 py-2.5 align-top text-xs font-medium text-[#263449] 2xl:text-sm">
                                        #{invoice.departureId} · {invoice.tripName}
                                      </td>}
                                      <td className="px-1 py-2.5 text-right align-top 2xl:px-1.5">
                                        <p className="whitespace-nowrap text-xs font-semibold tabular-nums text-[#263449] 2xl:text-sm">
                                          {formatVnd(invoice.totalAmount)}
                                        </p>
                                      </td>
                                      <td className="px-1 py-2.5 text-center align-top 2xl:px-1.5">
                                        <InvoiceStatusBadge status={invoice.status} wrap />
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        ) : (
                          <div className="space-y-3 border-t border-[#D8E2EF] px-3 py-10 text-center">
                            <FileSpreadsheet
                              aria-hidden="true"
                              className="mx-auto size-9 text-[#3D4E66]"
                            />
                            <h2 className="font-bold text-[#263449]">Không có hóa đơn khớp bộ lọc</h2>
                            <p className="text-sm text-[#3D4E66]">
                              Hãy thử đổi trạng thái thanh toán, chọn chuyến khác hoặc xóa từ khóa tìm kiếm.
                            </p>
                          </div>
                        )}
                      </section>
                    ) : (
                      <section aria-label="Danh sách tra cứu vé" className="space-y-4">
                        <p role="status" className="text-sm text-[#3D4E66]">
                          Tìm thấy <strong className="font-semibold text-[#263449] tabular-nums">{data.totalTickets}</strong> vé theo bộ lọc hiện tại · Trang{" "}
                          <span className="tabular-nums">{data.page}/{Math.max(1, data.ticketTotalPages)}</span>
                        </p>

                        {data.tickets.length > 0 ? (
                          <div
                            role="region"
                            aria-label="Bảng tra cứu vé theo chuyến và khách"
                            tabIndex={0}
                            className={`relative overflow-x-auto rounded-[8px] border border-[#D8E2EF] bg-white ${focusBlue}`}
                          >
                            <table className="w-full border-separate border-spacing-0 text-sm [&_tbody_tr:not(:last-child)>*]:border-b [&_tbody_tr>*]:border-[#E8EEF8]"
                              style={{ minWidth: hasOpenModal ? 640 : 1190 + ticketColumns.addedWidth }}>
                              <caption className="sr-only">
                                Bảng tra cứu vé hành khách tách biệt trạng thái thanh toán và trạng thái điểm danh lên xe
                              </caption>
                              <thead className="bg-[#1A4280] text-left text-xs font-semibold text-white">
                                <tr>
                                  <th scope="col" className="sticky left-0 z-20 min-w-[132px] border-b border-r border-[#2E5CA5] bg-[#1A4280] px-2.5 py-2.5">
                                    {hasOpenModal ? "Ghế & hành khách" : "Ghế"}
                                  </th>
                                  {!hasOpenModal && <>
                                    <th scope="col" className="px-2.5 py-2.5">Hành khách</th>
                                    <th scope="col" className="px-2.5 py-2.5">Số điện thoại</th>
                                    <th scope="col" className="px-2.5 py-2.5">ID chi tiết vé</th>
                                  </>}
                                  <th scope="col" className="relative border-b border-[#163669] px-2.5 py-2.5 pr-4"
                                    style={hasOpenModal ? undefined : { minWidth: ticketColumns.widths.departure }}>
                                    Khởi hành lúc
                                    {!hasOpenModal && ticketColumns.handle("departure", "Khởi hành lúc")}
                                  </th>
                                  <th scope="col" className="relative border-b border-[#163669] px-2.5 py-2.5 pr-4"
                                    style={hasOpenModal ? undefined : { minWidth: ticketColumns.widths.boarded }}>
                                    Lên xe lúc
                                    {!hasOpenModal && ticketColumns.handle("boarded", "Lên xe lúc")}
                                  </th>
                                  <th scope="col" className="border-b border-[#163669] px-2.5 py-2.5">
                                    {hasOpenModal ? "Hóa đơn & chuyến" : "Hóa đơn"}
                                  </th>
                                  {!hasOpenModal && <>
                                    <th scope="col" className="px-2.5 py-2.5">Mã thanh toán</th>
                                    <th scope="col" className="px-2.5 py-2.5">Chuyến</th>
                                  </>}
                                  <th scope="col" className="border-b border-[#163669] px-2.5 py-2.5 text-right">
                                    Đơn giá
                                  </th>
                                  <th scope="col" className="border-b border-[#163669] px-2.5 py-2.5 text-center">
                                    Trạng thái vé
                                  </th>
                                  <th scope="col" className="border-b border-[#163669] px-2.5 py-2.5 text-center">
                                    Điểm danh
                                  </th>
                                </tr>
                              </thead>
                              <tbody>
                                {data.tickets.map((ticket) => {
                                  const parentInvoice = data.invoices.find(
                                    (inv) => inv.invoiceId === ticket.invoiceId,
                                  );
                                  const canOpen = !!(parentInvoice || source?.readInvoiceDetail);
                                  const open = () => openInvoiceDetail(ticket.invoiceId, parentInvoice ?? null);
                                  const isHighlighted = ticket.invoiceId === highlightedInvoiceId;
                                  return (
                                    <tr key={ticket.detailId}
                                      data-highlighted={isHighlighted ? "true" : undefined}
                                      className={cn(
                                        "group",
                                        canOpen && recordRowClass,
                                        isHighlighted
                                          ? "bg-[#E8EEF8] hover:bg-[#E8EEF8] focus-within:bg-[#E8EEF8]"
                                          : "bg-white even:bg-[#F7FAFE] hover:bg-[#EEF4FC] focus-within:bg-[#EEF4FC]",
                                      )}
                                      onClick={canOpen ? openRecordFromRow : undefined}>
                                      <th
                                        scope="row"
                                        className="sticky left-0 z-10 min-w-[132px] border-r border-[#E8EEF8] bg-inherit px-2.5 py-2.5 text-left font-normal"
                                      >
                                        <p className="font-semibold text-[#263449]">
                                          {canOpen ? <button type="button" data-record className={recordButtonClass + " font-mono"}
                                            onClick={open} aria-label={`Xem hóa đơn #${ticket.invoiceId} của vé #${ticket.detailId}`}>
                                            {ticket.seatName}
                                          </button> : <span className="font-mono">{ticket.seatName}</span>}{" "}
                                          {hasOpenModal && `· ${ticket.passengerName}`}
                                        </p>
                                        {hasOpenModal && <p className="mt-0.5 font-mono text-xs text-[#3D4E66]">
                                          Chi tiết vé #{ticket.detailId}
                                          {ticket.passengerPhone ? ` · ${ticket.passengerPhone}` : ""}
                                        </p>}
                                      </th>
                                      {!hasOpenModal && <>
                                        <td className="px-2.5 py-2.5 align-top font-semibold">{ticket.passengerName}</td>
                                        <td className="whitespace-nowrap px-2.5 py-2.5 align-top tabular-nums">{ticket.passengerPhone ?? "—"}</td>
                                        <td className="px-2.5 py-2.5 align-top font-mono text-xs">#{ticket.detailId}</td>
                                      </>}
                                      <td className="px-2.5 py-2.5 align-top">
                                        <VietnamTimeCell iso={ticket.departureAt} emphasize className={hasOpenModal ? undefined : "flex-nowrap"} />
                                      </td>
                                      <td className="px-2.5 py-2.5 align-top">
                                        <VietnamTimeCell iso={ticket.checkInTime} className={hasOpenModal ? undefined : "flex-nowrap"} />
                                      </td>
                                      <td className="px-2.5 py-2.5 align-top">
                                        <p className="font-mono text-xs font-semibold text-[#263449]">
                                          #{ticket.invoiceId}
                                          {hasOpenModal && ticket.paymentCode ? ` (${ticket.paymentCode})` : ""}
                                        </p>
                                        {hasOpenModal && <><p className="mt-0.5 text-xs font-semibold text-[#263449]">
                                          {ticket.tripName}
                                        </p>
                                        <p className="mt-0.5 text-xs tabular-nums text-[#3D4E66]">
                                          Chuyến #{ticket.departureId}
                                        </p></>}
                                      </td>
                                      {!hasOpenModal && <>
                                        <td className="px-2.5 py-2.5 align-top font-mono text-xs">{ticket.paymentCode ?? "—"}</td>
                                        <td className="px-2.5 py-2.5 align-top text-xs font-semibold">#{ticket.departureId} · {ticket.tripName}</td>
                                      </>}
                                      <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums text-[#263449]">
                                        {ticket.unitPrice ? formatVnd(ticket.unitPrice) : "—"}
                                      </td>
                                      <td className="px-3 py-3 text-center">
                                        <TicketStatusBadge status={ticket.status} invoiceStatus={ticket.invoiceStatus} />
                                      </td>
                                      <td className="px-3 py-3 text-center">
                                        <CheckInStatusBadge status={ticket.checkInStatus} ticketStatus={ticket.status} invoiceStatus={ticket.invoiceStatus} />
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        ) : (
                          <div className="space-y-3 rounded-[8px] border border-[#D8E2EF] bg-white py-10 text-center">
                            <Ticket
                              aria-hidden="true"
                              className="mx-auto size-9 text-[#3D4E66]"
                            />
                            <h2 className="font-bold text-[#263449]">Không tìm thấy vé khớp bộ lọc</h2>
                            <p className="text-sm text-[#3D4E66]">
                              Bạn có thể đổi trạng thái vé, trạng thái điểm danh hoặc chọn chuyến khởi hành khác.
                            </p>
                          </div>
                        )}
                      </section>
                    )}

                    {totalPages !== undefined && totalPages > 1 && (
                      <nav
                        aria-label={activeTab === "tickets" ? "Phân trang vé" : "Phân trang hóa đơn"}
                        className="flex flex-wrap items-center justify-between gap-3 print:hidden"
                      >
                        <button
                          type="button"
                          disabled={query.page <= 1}
                          onClick={() => {
                            setSelectedModal(null);
                            setLastOpenedInvoiceId(null);
                            setQuery((prev) => ({ ...prev, page: prev.page - 1 }));
                          }}
                          className={secondaryButtonClass}
                        >
                          Trang trước
                        </button>
                        <p className="text-sm">
                          Trang {data.page}/{totalPages}
                        </p>
                        <button
                          type="button"
                          disabled={query.page >= totalPages}
                          onClick={() => {
                            setSelectedModal(null);
                            setLastOpenedInvoiceId(null);
                            setQuery((prev) => ({ ...prev, page: prev.page + 1 }));
                          }}
                          className={secondaryButtonClass}
                        >
                          Trang sau
                        </button>
                      </nav>
                    )}
                  </>
                )}
                </MasterDetailSplit>
              </>
            )}

            {/* TAB 3: CUSTOMER BOOKING & TICKET HISTORY (Connected to /api/staff/customers) */}
            {activeTab === "customers" && (
              <section aria-label="Tra cứu hóa đơn và vé theo khách hàng" className="space-y-6">
                <form
                  onSubmit={handleCustomerFilterSubmit}
                  className={cn(filterToolbarClass, "grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto] print:hidden", hasOpenModal && "hidden xl:grid")}
                >
                  <div className="flex min-w-0 flex-col justify-between gap-1.5">
                    <label htmlFor="customer-lookup-q" className="text-sm font-semibold">
                      Tìm khách hàng theo họ tên, email hoặc số điện thoại
                    </label>
                    <input
                      id="customer-lookup-q"
                      type="search"
                      value={customerSearchDraft}
                      maxLength={100}
                      placeholder="Ví dụ: Trần Khách, 0901234567…"
                      onChange={(e) => setCustomerSearchDraft(e.target.value)}
                      className={`${controlClass} w-full`}
                    />
                  </div>
                  <div className="flex items-end">
                    <button
                      type="submit"
                      className={
                        hasOpenModal ? brandButtonClass : primaryYellowButtonClass
                      }
                    >
                      <Search aria-hidden="true" className="size-4" />
                      Tìm khách hàng
                    </button>
                  </div>
                </form>

                <MasterDetailSplit detail={detail} onClose={() => closeInvoiceDetail()}>
                {customerPageState.status === "loading" && (
                  <p role="status" className="py-10 text-center text-sm text-[#3D4E66]">
                    Đang tải danh sách khách hàng…
                  </p>
                )}

                {customerPageState.status === "error" && (
                  <div
                    role="alert"
                    className="space-y-3 rounded-[8px] border border-[#D8E2EF] bg-white p-8 text-center"
                  >
                    <p className="text-sm font-semibold text-[#C62828]">
                      Không thể tải danh bạ khách hàng lúc này.
                    </p>
                    <button
                      type="button"
                      onClick={() => setCustomerAppliedQuery((prev) => ({ ...prev }))}
                      className={secondaryButtonClass}
                    >
                      Thử tải lại
                    </button>
                  </div>
                )}

                {customerPageState.status === "ready" && customerPageState.data && (
                  <div className="space-y-6">
                    {customerPageState.data.items.length > 0 ? (
                      <div
                        role="region"
                        aria-label="Danh sách khách hàng"
                        tabIndex={0}
                        className={`relative overflow-x-auto rounded-[8px] border border-[#D8E2EF] bg-white ${focusBlue}`}
                      >
                        <table className="w-full min-w-[600px] border-collapse text-sm">
                          <caption className="sr-only">
                            Danh sách khách hàng và số lượng hóa đơn trong phạm vi phụ trách
                          </caption>
                          <thead className="border-b border-[#D8E2EF] bg-[#E8EEF8] text-left text-xs font-semibold text-[#263449]">
                            <tr>
                              <th scope="col" className="px-3 py-3">
                                Khách hàng
                              </th>
                              <th scope="col" className="px-3 py-3">{hasOpenModal ? "Liên hệ" : "Số điện thoại"}</th>
                              {!hasOpenModal && <th scope="col" className="px-3 py-3">Email</th>}
                              <th scope="col" className="px-3 py-3 text-right">
                                Số hóa đơn
                              </th>
                              <th scope="col" className="px-3 py-3">
                                Đặt vé gần nhất
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E8EEF8]">
                            {customerPageState.data.items.map((cust) => (
                              <tr key={cust.user_id} className={cn("bg-white even:bg-[#F7FAFE] hover:bg-[#EEF4FC] focus-within:bg-[#EEF4FC]", recordRowClass)}
                                onClick={openRecordFromRow}>
                                <th scope="row" className="px-3 py-3 text-left font-semibold text-[#263449]">
                                  <button type="button" data-record onClick={() => setSelectedCustomerId(cust.user_id)}
                                    className={recordButtonClass} aria-label={`Xem lịch sử của ${cust.full_name}`}>
                                    {cust.full_name}
                                  </button>{" "}
                                  <span className="font-mono text-xs text-[#3D4E66]">
                                    (#{cust.user_id})
                                  </span>
                                </th>
                                <td className="px-3 py-3 text-xs text-[#3D4E66]">
                                  <p className="font-medium text-[#263449]">{cust.phone}</p>
                                  {hasOpenModal && <p className="break-all">{cust.email}</p>}
                                </td>
                                {!hasOpenModal && <td className="wrap-anywhere px-3 py-3 text-sm">{cust.email}</td>}
                                <td className="px-3 py-3 text-right font-semibold tabular-nums text-[#263449]">
                                  {cust.invoice_count}
                                </td>
                                <td className="px-3 py-3 text-xs tabular-nums text-[#3D4E66]">
                                  {cust.last_booking_at
                                    ? formatVietnamTimestamp(cust.last_booking_at)
                                    : "Chưa có"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div className="space-y-3 rounded-[8px] border border-[#D8E2EF] bg-white py-10 text-center">
                        <Users aria-hidden="true" className="mx-auto size-9 text-[#3D4E66]" />
                        <h2 className="font-bold text-[#263449]">Không tìm thấy khách hàng phù hợp</h2>
                        <p className="text-sm text-[#3D4E66]">
                          Hãy kiểm tra lại từ khóa hoặc phạm vi hóa đơn bạn đang phụ trách.
                        </p>
                      </div>
                    )}

                    {/* Selected Customer Bookings */}
                    {selectedCustomerId && (
                      <div className="space-y-4 rounded-[8px] border border-[#D8E2EF] bg-white p-4 sm:p-6">
                        {customerDetailState.status === "loading" && (
                          <p role="status" className="py-6 text-center text-sm text-[#3D4E66]">
                            Đang tải lịch sử hóa đơn và vé của khách hàng #{selectedCustomerId}…
                          </p>
                        )}

                        {customerDetailState.status === "error" && (
                          <p role="alert" className="py-6 text-center text-sm text-[#C62828]">
                            Không thể tải lịch sử hóa đơn của khách hàng này.
                          </p>
                        )}

                        {customerDetailState.status === "ready" &&
                          customerDetailState.detail &&
                          customerDetailState.invoices && (
                            <>
                              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#D8E2EF] pb-3">
                                <div>
                                  <h3 className="text-lg font-bold text-[#263449]">
                                    Hóa đơn và vé của khách:{" "}
                                    {customerDetailState.detail.customer.full_name}
                                  </h3>
                                  <p className="mt-0.5 text-xs text-[#3D4E66]">
                                    {customerDetailState.detail.customer.phone} ·{" "}
                                    {customerDetailState.detail.customer.email}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setSelectedCustomerId(null)}
                                  className={secondaryButtonClass}
                                >
                                  Đóng lịch sử khách
                                </button>
                              </div>

                              {customerDetailState.invoices.length > 0 ? (
                                <div role="region" aria-label="Bảng lịch sử đặt vé của khách" tabIndex={0} className={`relative overflow-x-auto rounded-[8px] border border-[#D8E2EF] ${focusBlue}`}>
                                  <table className="w-full table-fixed border-separate border-spacing-0 text-sm [&_tbody_tr:not(:last-child)>*]:border-b [&_tbody_tr>*]:border-[#E8EEF8]"
                                    style={hasOpenModal ? undefined : { minWidth: 760 + historyColumns.addedWidth }}>
                                    <colgroup>
                                      <col className={hasOpenModal ? "w-16" : undefined} style={hasOpenModal ? undefined : { width: historyColumns.widths.invoice }} />
                                      <col className={hasOpenModal ? "w-20" : undefined} style={hasOpenModal ? undefined : { width: historyColumns.widths.booked }} />
                                      <col className={hasOpenModal ? "w-20" : undefined} style={hasOpenModal ? undefined : { width: historyColumns.widths.paid }} />
                                      <col />
                                      <col className={hasOpenModal ? "w-24" : "w-28"} />
                                      <col className={hasOpenModal ? "w-24" : "w-32"} />
                                    </colgroup>
                                    <thead className="bg-[#1A4280] text-left text-xs font-semibold text-white">
                                      <tr>
                                        <th scope="col" className="sticky left-0 z-20 border-b border-r border-[#2E5CA5] bg-[#1A4280] px-2.5 py-2.5">
                                          Hóa đơn
                                          {!hasOpenModal && historyColumns.handle("invoice", "Hóa đơn")}
                                        </th>
                                        <th scope="col" className="relative border-b border-[#163669] px-2.5 py-2.5 pr-4">
                                          Đặt lúc
                                          {!hasOpenModal && historyColumns.handle("booked", "Đặt lúc")}
                                        </th>
                                        <th
                                          scope="col"
                                          title="Thời điểm hệ thống ghi nhận giao dịch thành công đầu tiên (giờ Việt Nam)"
                                          className="relative border-b border-[#163669] px-2.5 py-2.5 pr-4"
                                        >
                                          Thanh toán lúc
                                          {!hasOpenModal && historyColumns.handle("paid", "Thanh toán lúc")}
                                        </th>
                                        <th scope="col" className="border-b border-[#163669] px-2.5 py-2.5">
                                          Chuyến khởi hành
                                        </th>
                                        <th
                                          scope="col"
                                          className="border-b border-[#163669] px-2.5 py-2.5 text-right"
                                        >
                                          Tổng tiền
                                        </th>
                                        <th
                                          scope="col"
                                          className="border-b border-[#163669] px-2.5 py-2.5 text-center"
                                        >
                                          Trạng thái
                                        </th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {customerDetailState.invoices.map((inv) => {
                                        const isHighlighted = inv.invoiceId === highlightedInvoiceId;
                                        return (
                                          <tr key={inv.invoiceId}
                                            data-highlighted={isHighlighted ? "true" : undefined}
                                            className={cn(
                                              "group",
                                              recordRowClass,
                                              isHighlighted
                                                ? "bg-[#E8EEF8] hover:bg-[#E8EEF8] focus-within:bg-[#E8EEF8]"
                                                : "bg-white even:bg-[#F7FAFE] hover:bg-[#EEF4FC] focus-within:bg-[#EEF4FC]",
                                            )}
                                            onClick={openRecordFromRow}>
                                            <th
                                              scope="row"
                                              className="sticky left-0 z-10 border-r border-[#E8EEF8] bg-inherit px-2.5 py-2.5 text-left align-top font-mono font-bold"
                                            >
                                              <button type="button" data-record className={recordButtonClass}
                                                onClick={() => openInvoiceDetail(inv.invoiceId, inv)}
                                                aria-current={inv.invoiceId === selectedModal?.invoiceId ? "true" : undefined}
                                                aria-label={`Xem hóa đơn #${inv.invoiceId}`}>
                                                #{inv.invoiceId}
                                              </button>
                                            </th>
                                            <td className="px-2.5 py-2.5 align-top">
                                              <VietnamTimeCell iso={inv.createdAt} emphasize className={hasOpenModal ? undefined : "flex-nowrap"} />
                                            </td>
                                            <td className="px-2.5 py-2.5 align-top">
                                              {inv.status === "Paid" && inv.paidAt ? (
                                                <VietnamTimeCell iso={inv.paidAt} className={hasOpenModal ? undefined : "flex-nowrap"} />
                                              ) : (
                                                <span className="text-xs tabular-nums text-[#3D4E66]">—</span>
                                              )}
                                            </td>
                                            <td className="px-2.5 py-2.5 align-top">
                                              <p className="font-semibold text-[#263449]">{inv.tripName}</p>
                                              <p className="mt-0.5 text-xs tabular-nums text-[#3D4E66]">Chuyến #{inv.departureId}</p>
                                            </td>
                                            <td className="px-2.5 py-2.5 text-right align-top font-semibold tabular-nums whitespace-nowrap text-[#263449]">
                                              {formatVnd(inv.totalAmount)}
                                            </td>
                                            <td className="px-2.5 py-2.5 text-center align-top">
                                              <InvoiceStatusBadge status={inv.status} />
                                            </td>
                                          </tr>
                                        );
                                      })}
                                    </tbody>
                                  </table>
                                </div>
                              ) : (
                                <p className="py-6 text-center text-sm text-[#3D4E66]">
                                  Khách hàng này chưa có hóa đơn nào trong phạm vi hiển thị.
                                </p>
                              )}
                            </>
                          )}
                      </div>
                    )}
                  </div>
                )}
                </MasterDetailSplit>
              </section>
            )}
            </TabsContent>
          </Tabs>
        )}

    </div>
  );
}
