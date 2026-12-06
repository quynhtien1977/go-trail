"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { InvoiceStatusBadge } from "@/components/invoices/invoice-detail-dialog";
import { useResource } from "@/components/staff-ops/shared";
import { Button } from "@/components/ui/button";
import { alignedColumnHeaderClass } from "@/components/ui/master-detail-split";
import { Pagination } from "@/components/ui/pagination";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatVietnamDateTime, formatVnd } from "@/lib/catalog-client";
import { farePromotionApi } from "@/lib/staff-ops-client";
import { cn } from "@/lib/utils";
import type { PromotionDetailQuery } from "@/schemas/promotions";
import { BulkFarePromotionForm } from "./bulk-fare-promotion-form";
import { FarePromotionEditor } from "./fare-promotion-editor";
import { VoucherPromotionEditor } from "./voucher-promotion-editor";

type Program = Pick<PromotionDetailQuery, "id" | "source" | "type">;
type Tab = PromotionDetailQuery["tab"];
type FormActions = { busy: boolean; setBusy: (value: boolean) => void; onClose: () => void; onSaved: () => void };
const cell = "px-2.5 py-2.5 align-top sm:px-3";
const dateOptions = { dateStyle: "short", timeStyle: "short" } as const;

export function PromotionDetailTabsList({ busy }: { busy: boolean }) {
  return (
    <TabsList
      tone="backoffice"
      aria-label="Chi tiết chương trình khuyến mãi"
      className="grid w-full grid-cols-3 [&>:last-child:nth-child(odd)]:col-span-1 sm:grid"
    >
      <TabsTrigger value="trips" tone="backoffice" className="min-h-10 px-2 text-xs sm:text-sm" disabled={busy}>
        Tuyến áp dụng
      </TabsTrigger>
      <TabsTrigger value="invoices" tone="backoffice" className="min-h-10 px-2 text-xs sm:text-sm" disabled={busy}>
        Hóa đơn
      </TabsTrigger>
      <TabsTrigger value="configuration" tone="backoffice" className="min-h-10 px-2 text-xs sm:text-sm">
        Cấu hình
      </TabsTrigger>
    </TabsList>
  );
}

export function PromotionConfigurationPanel({ program, onOpenCampaign, ...actions }: FormActions & {
  program: Program;
  onOpenCampaign: (id: number) => void;
}) {
  if (program.source === "campaign") return <CampaignConfiguration program={program} {...actions} />;
  if (program.type === "voucher") return <VoucherPromotionEditor id={program.id} {...actions} />;
  return <FarePromotionEditor kind={program.type} tripId={program.id} onOpenCampaign={onOpenCampaign} {...actions} />;
}

export function PromotionRecordDetail({ program, initialTab = "trips", onOpenCampaign, ...actions }: FormActions & {
  program: Program;
  initialTab?: Tab;
  onOpenCampaign: (id: number) => void;
}) {
  return (
    <Tabs defaultValue={initialTab} className="w-full gap-0">
      <div className="border-b border-[#D8E2EF] bg-[#E8EEF8] px-3 pb-3 sm:px-4">
        <PromotionDetailTabsList busy={actions.busy} />
      </div>
      <TabsContent value="trips" className="mt-0"><PromotionRecords program={program} tab="trips" /></TabsContent>
      <TabsContent value="invoices" className="mt-0"><PromotionRecords program={program} tab="invoices" /></TabsContent>
      <TabsContent value="configuration" className="mt-0 px-3 py-4 sm:px-4">
        <PromotionConfigurationPanel program={program} onOpenCampaign={onOpenCampaign} {...actions} />
      </TabsContent>
    </Tabs>
  );
}

function CampaignConfiguration({ program, ...actions }: FormActions & { program: Program }) {
  const config = useResource(`campaign:${program.id}`, () => farePromotionApi.detail({ ...program, tab: "configuration" }));
  if (config.error) return <LoadError message={config.error} onRetry={config.reload} />;
  if (config.data?.tab !== "configuration") return <p role="status" className="text-sm text-[#3D4E66]">Đang tải cấu hình…</p>;
  return <BulkFarePromotionForm kind={config.data.campaign.kind} campaign={config.data.campaign} {...actions} />;
}

function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <div role="alert" className="m-3 space-y-2 rounded-[8px] border border-[#D8E2EF] bg-[#F8FAFD] p-3 text-sm sm:m-4">
    <p>{message}</p><Button variant="outline" onClick={onRetry}>Thử lại</Button>
  </div>;
}

function groupTierUnitPrice(basePrice: string, percent: number): string {
  const base = BigInt(basePrice);
  return (base - (base * BigInt(percent)) / BigInt(100)).toString();
}

export function PromotionRecords({ program, tab }: { program: Program; tab: "trips" | "invoices" }) {
  const [page, setPage] = useState(1);
  const resource = useResource(`${program.source}:${program.type}:${program.id}:${tab}:${page}`,
    () => farePromotionApi.detail({ ...program, tab, page }));
  if (resource.error) return <LoadError message={resource.error} onRetry={resource.reload} />;
  const data = resource.data;
  if (!data || data.tab === "configuration") {
    return <p role="status" className="px-3 py-4 text-sm text-[#3D4E66] sm:px-4">Đang tải {tab === "trips" ? "tuyến" : "hóa đơn"}…</p>;
  }

  const count = data.items.pagination.totalItems;
  const hasMultiplePages = data.items.pagination.totalPages > 1;
  const isTripTab = data.tab === "trips";
  const showAllTripsNote = isTripTab && data.all_trips;
  const hasFooter = showAllTripsNote || (count > 0 && hasMultiplePages);
  const noun = isTripTab ? "tuyến" : "hóa đơn";
  const empty = isTripTab ? "Chưa có tuyến áp dụng." : data.recorded
    ? "Chưa có hóa đơn áp dụng chương trình này." : "Ưu đãi theo tuyến trước đây chưa lưu liên kết chương trình trên hóa đơn.";
  return (
    <div className="min-w-0">
      {data.items.items.length === 0 ? (
        <p className="px-3 py-6 text-sm text-[#3D4E66] sm:px-4">{empty}</p>
      ) : (
        <div className={hasFooter ? "@container overflow-x-auto border-b border-[#D8E2EF]" : "@container overflow-x-auto rounded-b-[8px]"}>
          {isTripTab ? (
            <table aria-label="Tuyến áp dụng" className="w-full table-fixed border-separate border-spacing-0 text-left text-sm">
              <thead className="bg-[#1A4280] text-xs text-white">
                <tr className={alignedColumnHeaderClass}>
                  <th scope="col" className={cell}>Tuyến trekking</th>
                  {program.type === "voucher" ? (
                    <th scope="col" className={`${cell} w-[25%] text-right`}>Giá gốc</th>
                  ) : program.type === "sale" ? (
                    <>
                      <th scope="col" className={`${cell} hidden w-[21%] text-right @md:table-cell`}>Giá gốc</th>
                      <th scope="col" className={`${cell} w-[31%] text-right @md:w-[22%]`}>
                        <span className="@md:hidden">Giá vé</span><span className="hidden @md:inline">Giá ưu đãi</span>
                      </th>
                    </>
                  ) : (
                    <>
                      <th scope="col" className={`${cell} hidden w-[19%] text-right @md:table-cell`}>Giá gốc</th>
                      <th scope="col" className={`${cell} w-[36%] @md:w-[29%]`}>Giá theo bậc</th>
                    </>
                  )}
                  <th scope="col" className={`${cell} w-[7.75rem] text-center @md:w-[8.5rem]`}>Hiển thị</th>
                </tr>
              </thead>
              <tbody className="[&_tr:not(:last-child)>*]:border-b [&_tr>*]:border-[#E8EEF8]">
                {data.items.items.map(trip => (
                  <tr key={trip.trip_id} className="bg-white even:bg-[#F7FAFE]">
                    <th scope="row" className={`${cell} wrap-anywhere font-semibold text-[#263449]`}>{trip.name}</th>
                    {program.type === "voucher" ? (
                      <td className={`${cell} text-right font-semibold tabular-nums text-[#263449]`}>
                        {trip.base_price ? formatVnd(trip.base_price) : "—"}
                      </td>
                    ) : program.type === "sale" ? (
                      <>
                        <td className={`${cell} hidden text-right tabular-nums text-[#3D4E66] @md:table-cell`}>
                          {trip.base_price ? formatVnd(trip.base_price) : "—"}
                        </td>
                        <td className={`${cell} text-right tabular-nums`}>
                          {trip.base_price && trip.sale_price && (
                            <del className="block text-xs font-normal text-[#616161] @md:hidden">
                              {formatVnd(trip.base_price)}
                            </del>
                          )}
                          {trip.sale_price ? (
                            <span className="font-semibold text-[#186734]">{formatVnd(trip.sale_price)}</span>
                          ) : (
                            <span className="text-xs text-[#3D4E66]">
                              {trip.base_price ? formatVnd(trip.base_price) : "Chưa giảm"}
                            </span>
                          )}
                        </td>
                      </>
                    ) : (
                      <>
                        <td className={`${cell} hidden text-right tabular-nums text-[#3D4E66] @md:table-cell`}>
                          {trip.base_price ? formatVnd(trip.base_price) : "—"}
                        </td>
                        <td className={cell}>
                          {trip.base_price && (
                            <p className="mb-1 text-xs text-[#3D4E66] @md:hidden">
                              Gốc: <strong className="tabular-nums text-[#263449]">{formatVnd(trip.base_price)}</strong>
                            </p>
                          )}
                          {(trip.group_tiers ?? []).length > 0 ? (
                            <div className="space-y-0.5">
                              {trip.group_tiers!.map(tier => {
                                const unit = trip.base_price ? groupTierUnitPrice(trip.base_price, tier.percent) : null;
                                return (
                                  <p key={tier.min_seats} className="text-xs leading-5 tabular-nums text-[#263449]">
                                    ≥{tier.min_seats} ghế (−{tier.percent}%)
                                    {unit ? <>: <strong className="text-[#186734]">{formatVnd(unit)}</strong></> : ""}
                                  </p>
                                );
                              })}
                            </div>
                          ) : (
                            <span className="text-xs text-[#3D4E66]">—</span>
                          )}
                        </td>
                      </>
                    )}
                    <td className={`${cell} text-center`}>
                      <span className={`inline-block whitespace-nowrap rounded-[5px] px-2 py-0.5 text-xs font-semibold ${
                        trip.is_active ? "bg-[#E8F5E9] text-[#186734]" : "bg-[#F5F5F5] text-[#616161]"
                      }`}>
                        {trip.is_active ? "Đang hiển thị" : "Tuyến tạm ẩn"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table aria-label="Hóa đơn áp dụng" className="w-full table-fixed border-separate border-spacing-0 text-left text-sm">
              <thead className="bg-[#1A4280] text-xs text-white">
                <tr className={alignedColumnHeaderClass}>
                  <th scope="col" className={`${cell} w-[25%] @md:w-[21%]`}>Hóa đơn</th>
                  <th scope="col" className={cell}>Tuyến</th>
                  <th scope="col" className={`${cell} w-[36%] text-right @md:w-[23%]`}>
                    <span className="@md:hidden">Số tiền</span><span className="hidden @md:inline">Tổng tiền</span>
                  </th>
                  <th scope="col" className={`${cell} hidden w-[21%] text-right @md:table-cell`}>Giảm giá</th>
                </tr>
              </thead>
              <tbody className="[&_tr:not(:last-child)>*]:border-b [&_tr>*]:border-[#E8EEF8]">
                {data.items.items.map(invoice => (
                  <tr key={invoice.invoice_id} className="bg-white even:bg-[#F7FAFE]">
                    <th scope="row" className={`${cell} text-left font-normal`}>
                      <Link
                        href={`/staff/invoices?invoice=${invoice.invoice_id}`}
                        aria-label={`Mở hóa đơn #${invoice.invoice_id} tại trang Hóa đơn & vé`}
                        className="inline-flex items-center gap-1 rounded-sm font-semibold tabular-nums text-[#2458A6] underline-offset-2 hover:text-[#1A4280] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2458A6]"
                      >
                        <span>#{invoice.invoice_id}</span>
                        <ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0" />
                      </Link>
                      <time dateTime={invoice.created_at} className="mt-1 block text-xs tabular-nums text-[#3D4E66]">
                        {formatVietnamDateTime(invoice.created_at, dateOptions)}
                      </time>
                    </th>
                    <td className={`${cell} wrap-anywhere`}>
                      <p className="mb-1 font-semibold text-[#263449]">{invoice.trip_name}</p>
                      <InvoiceStatusBadge status={invoice.status} wrap />
                    </td>
                    <td className={`${cell} text-right tabular-nums [overflow-wrap:break-word]`}>
                      <span className="block text-xs text-[#3D4E66] @md:hidden">Tổng tiền</span>
                      <p className="font-semibold text-[#263449]">{formatVnd(invoice.total_amount)}</p>
                      <p className="mt-1.5 text-xs text-[#3D4E66] @md:hidden">
                        <span className="block">Giảm giá</span>
                        <span className="font-semibold text-[#1A4280]">
                          {invoice.discount_amount === null ? "—" : formatVnd(invoice.discount_amount)}
                        </span>
                      </p>
                    </td>
                    <td className={`${cell} hidden text-right font-semibold tabular-nums text-[#1A4280] [overflow-wrap:break-word] @md:table-cell`}>
                      {invoice.discount_amount === null ? "—" : formatVnd(invoice.discount_amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      {showAllTripsNote && (
        <p className={cn(
          "bg-[#E8EEF8]/65 px-3 py-2 text-xs font-medium text-[#1A4280] sm:px-4",
          hasMultiplePages ? "border-b border-[#D8E2EF]" : "rounded-b-[8px]",
        )}>
          Áp dụng cho tất cả tuyến đang hoạt động.
        </p>
      )}
      {count > 0 && hasMultiplePages && (
        <div className="px-3 py-3 sm:px-4">
          <Pagination {...data.items.pagination} noun={noun} label={`Phân trang ${noun} áp dụng`} onChange={setPage} />
        </div>
      )}
    </div>
  );
}
