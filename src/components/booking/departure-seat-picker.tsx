"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import type { SeatMapDto } from "@/schemas/seat-map";
import { fetchDeparturePickups, fetchDepartureSeats, fetchFareQuote } from "@/lib/booking-client";
import { applyVoucherSelection, availableSelection, unitPriceDisplay } from "@/lib/booking-presentation";
import { formatVnd } from "@/lib/catalog-client";
import { SeatMap } from "./seat-map";
import { PassengerCheckout } from "./passenger-checkout";
import type { DeparturePickupSource } from "@/lib/booking-checkout";
import { groupFare } from "@/lib/group-fare";
import type { FareQuote, FareTier } from "@/schemas/fare";

export function DepartureSeatPicker({ tripId, tripName, departureId, departureDate, price, originalPrice, tiers, departurePickups, onBookingLockChange }: {
  tripId: number; tripName: string; departureId: number; departureDate: string; price: string; originalPrice?: string;
  departurePickups?: DeparturePickupSource;
  tiers: FareTier[];
  onBookingLockChange?: (locked: boolean) => void;
}) {
  const { status: sessionStatus, data: session } = useSession();
  const canChoose = sessionStatus === "authenticated" && ["Customer", "Admin"].includes(session?.user.role ?? "");
  const callbackUrl = `/trips/${tripId}?departure=${departureId}#seat-selection`;
  const loginQuery = new URLSearchParams({ callbackUrl });
  const [map, setMap] = useState<SeatMapDto | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  const [bookingLocked, setBookingLocked] = useState(false);
  const [schedule, setSchedule] = useState<{ id: number; data: DeparturePickupSource | null } | null>(null);
  const [voucherDraft, setVoucherDraft] = useState("");
  const [voucher, setVoucher] = useState<string>();
  const [voucherInputError, setVoucherInputError] = useState("");
  const [voucherQuoteRevision, setVoucherQuoteRevision] = useState(0);
  const [stepQuoteResult, setStepQuoteResult] = useState<{ key: string; quote?: FareQuote; error?: string }>();

  // The confirmed schedule of this departure; without it checkout stays a preview and cannot hold seats.
  useEffect(() => {
    const controller = new AbortController();
    fetchDeparturePickups(departureId, controller.signal)
      .then(data => { if (!controller.signal.aborted) setSchedule({ id: departureId, data }); })
      .catch(() => { if (!controller.signal.aborted) setSchedule({ id: departureId, data: null }); });
    return () => controller.abort();
  }, [departureId, revision]);

  // A result from a previous departure is never reused; mismatches read as "not loaded yet".
  const currentSchedule = schedule?.id === departureId ? schedule : null;

  useEffect(() => {
    const controller = new AbortController();
    let timeout: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const data = await fetchDepartureSeats(departureId, controller.signal);
        if (controller.signal.aborted) return;
        setMap(data);
        setError(null);
        // Keep selection reconciliation in render below; no server mutation.
      } catch {
        if (!controller.signal.aborted) setError("Không thể cập nhật sơ đồ ghế. Vui lòng thử lại.");
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          timeout = setTimeout(refresh, 5000);
        }
      }
    }
    void refresh();
    return () => { controller.abort(); clearTimeout(timeout); };
  }, [departureId, revision]);

  const currentSelection = map ? availableSelection(map, selected) : [];
  if (currentSelection.length !== selected.length) {
    setSelected(currentSelection);
    setNotice("Một số ghế vừa thay đổi trạng thái và đã được bỏ khỏi danh sách đang chọn.");
  }

  const labels = map?.vehicles.flatMap(vehicle => vehicle.seats.filter(seat => currentSelection.includes(seat.dep_seat_id))
    .map(seat => seat.seat_name)) ?? [];
  const passengerSeats = map?.vehicles.flatMap((vehicle, index) => vehicle.seats.filter(seat => currentSelection.includes(seat.dep_seat_id))
    .map(seat => ({ id: seat.dep_seat_id, label: seat.seat_name, vehicle: `Xe ${index + 1}` }))) ?? [];
  const group = groupFare(price, currentSelection.length, tiers);
  const unitPrice = unitPriceDisplay(price, originalPrice);
  const availableCount = map?.vehicles.reduce((count, vehicle) => count + vehicle.seats.filter(seat => seat.status === "Available").length, 0) ?? 0;
  const canAddSecondSeat = currentSelection.length === 1 && tiers[0]?.min_seats === 2 && availableCount >= 2
    && (map?.booking_seat_limit ?? 0) >= 2;
  const stepQuoteKey = `${departureId}:${currentSelection.length}:${price}:${voucher ?? ""}:${voucherQuoteRevision}`;
  const currentStepQuote = voucher && currentSelection.length > 0 && canChoose && stepQuoteResult?.key === stepQuoteKey
    ? stepQuoteResult
    : undefined;
  const checkingStepVoucher = Boolean(voucher && currentSelection.length > 0 && canChoose && !currentStepQuote);
  const appliedStepFare = currentStepQuote?.quote && !currentStepQuote.error && currentStepQuote.quote.fare.voucher_code === voucher
    ? currentStepQuote.quote.fare
    : undefined;

  useEffect(() => {
    if (!canChoose || !currentSelection.length || !voucher) return;
    const controller = new AbortController();
    fetchFareQuote(departureId, currentSelection.length, voucher, controller.signal)
      .then(result => {
        if (!controller.signal.aborted) setStepQuoteResult({ key: stepQuoteKey, quote: result });
      })
      .catch(cause => {
        if (controller.signal.aborted) return;
        const message = cause instanceof Error ? cause.message : "Chưa kiểm tra được mã giảm giá.";
        setStepQuoteResult({ key: stepQuoteKey, error: message });
      });
    return () => controller.abort();
  }, [canChoose, currentSelection.length, departureId, voucher, stepQuoteKey]);

  return (
    <div id="seat-selection" className="scroll-mt-[118px] space-y-4 text-[#212529]" aria-busy={loading}>
      {sessionStatus === "loading" ? <p role="status" className="text-sm text-[#5C636A]">Đang kiểm tra đăng nhập…</p>
        : sessionStatus === "unauthenticated" ? (
          <div className="space-y-3 rounded-[5px] border border-neutral-200 bg-neutral-50 p-3">
            <p className="text-sm">Đăng nhập để chọn ghế và đặt vé cho chuyến này.</p>
            <div className="flex flex-wrap items-center gap-3">
              <Link href={`/login?${loginQuery}`} className="inline-flex min-h-11 items-center rounded-[5px] bg-[#FEBB02] px-3 text-sm font-bold text-black hover:bg-[#E5A800]">Đăng nhập để đặt vé</Link>
              <Link href={`/register?${loginQuery}`} className="inline-flex min-h-11 items-center text-sm font-semibold text-[#186734] underline underline-offset-4">Tạo tài khoản</Link>
            </div>
          </div>
        ) : !canChoose && <p className="text-sm text-[#5C636A]">Vui lòng dùng tài khoản khách hàng để đặt vé.</p>}
      {loading && <p role="status" className="py-8 text-center text-sm text-[#5C636A]">Đang tải sơ đồ ghế…</p>}
      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm text-[#C62828]">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => { setLoading(true); setRevision(value => value + 1); }}
            className="font-semibold underline underline-offset-4 cursor-pointer"
          >
            Thử lại
          </button>
        </div>
      )}
      {map && <SeatMap map={map} selected={currentSelection} disabled={loading || !!error || bookingLocked || !canChoose}
        onToggle={id => { setNotice(""); setSelected(ids => ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id]); }} />}
      {!loading && !error && map && !map.vehicles.some(vehicle => vehicle.seats.length) &&
        <p className="text-sm text-[#5C636A]">Chuyến này chưa có sơ đồ ghế. Vui lòng liên hệ để được hỗ trợ.</p>}
      {!loading && !error && map?.vehicles.some(vehicle => vehicle.seats.length) && !map.vehicles.some(vehicle => vehicle.seats.some(seat => seat.status === "Available")) &&
        <p role="status" className="text-sm text-[#5C636A]">Hiện chưa có ghế trống. Sơ đồ sẽ tự động cập nhật hoặc bạn có thể chọn chuyến khác.</p>}
      <p role="status" className="text-sm text-[#8A5A00]">{notice}</p>
      {!departurePickups && currentSchedule && !currentSchedule.data && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm text-[#C62828]">
          <span>Không tải được điểm đón của chuyến này trước khi đặt chỗ.</span>
          <button
            type="button"
            onClick={() => { setLoading(true); setRevision(value => value + 1); }}
            className="font-semibold underline underline-offset-4 cursor-pointer"
          >
            Thử lại
          </button>
        </div>
      )}
      <dl className="divide-y divide-neutral-200 border-y border-neutral-200 text-sm">
        <div className="flex justify-between gap-3 py-3"><dt>Ghế đang chọn</dt><dd className="text-right font-semibold">{labels.length ? `${labels.length} ghế · ${labels.join(", ")}` : "Chưa chọn ghế"}</dd></div>
        <div className="flex items-center justify-between gap-3 py-3">
          <dt>Đơn giá mỗi ghế</dt>
          <dd className="text-right">
            {unitPrice.originalPrice && (
              <del className="block text-xs font-normal text-[#5C636A] line-through">{formatVnd(unitPrice.originalPrice)}</del>
            )}
            <span className="block font-bold text-[#186734]">{formatVnd(unitPrice.discountedPrice)}</span>
          </dd>
        </div>
        {group.tier && <>
          <div className="flex justify-between gap-3 py-3"><dt>Giảm nhóm ({group.tier.percent}%)</dt><dd className="font-semibold text-forest-dark">−{formatVnd(String(group.discount))}</dd></div>
          {!appliedStepFare && <div className="flex justify-between gap-3 py-3 font-bold"><dt>Tạm tính trước mã giảm giá</dt><dd>{formatVnd(String(group.total))}</dd></div>}
        </>}
        {appliedStepFare && <>
          <div className="flex justify-between gap-3 py-3 text-forest-dark">
            <dt className="min-w-0 break-words">Mã giảm giá {appliedStepFare.voucher_code}</dt>
            <dd className="shrink-0 font-semibold">−{formatVnd(appliedStepFare.voucher_discount)}</dd>
          </div>
          <div className="flex justify-between gap-3 py-3 font-bold">
            <dt>Tạm tính sau giảm giá</dt>
            <dd className="text-[#186734]">{formatVnd(appliedStepFare.total_amount)}</dd>
          </div>
        </>}
      </dl>
      <form className="space-y-2" onSubmit={event => {
        event.preventDefault();
        const next = applyVoucherSelection(voucher, voucherDraft);
        if (next.error) {
          setVoucherInputError(next.error);
          return;
        }
        setVoucher(next.voucher);
        setVoucherDraft(next.draft);
        setVoucherInputError("");
        setVoucherQuoteRevision(value => value + 1);
      }}>
        <label htmlFor={`seat-voucher-${departureId}`} className="block text-sm font-bold">Mã giảm giá</label>
        <div className="flex flex-wrap gap-2">
          <input
            id={`seat-voucher-${departureId}`}
            placeholder="Nhập mã giảm giá"
            className="min-h-11 min-w-0 flex-1 rounded-[5px] border border-neutral-400 px-3 text-sm"
            value={voucherDraft}
            maxLength={24}
            disabled={bookingLocked}
            onChange={event => {
              setVoucherDraft(event.target.value);
              if (voucherInputError) setVoucherInputError("");
            }}
            aria-describedby={
              voucherInputError ? `seat-voucher-input-error-${departureId}`
                : currentStepQuote?.error ? `seat-voucher-quote-error-${departureId}`
                  : undefined
            }
          />
          <button
            type="submit"
            disabled={!voucherDraft.trim() || bookingLocked}
            className="inline-flex min-h-11 items-center justify-center rounded-[5px] border border-[#186734] px-3.5 py-2 text-sm font-bold text-[#186734] hover:bg-emerald-50 disabled:cursor-not-allowed disabled:border-neutral-300 disabled:bg-neutral-100 disabled:text-[#5C636A]"
          >
            Áp dụng
          </button>
          {voucher && (
            <button
              type="button"
              disabled={bookingLocked}
              onClick={() => {
                setVoucher(undefined);
                setVoucherDraft("");
                setVoucherInputError("");
              }}
              className="inline-flex min-h-11 items-center justify-center rounded-[5px] px-3 py-2 text-sm font-semibold text-[#186734] underline underline-offset-4 disabled:opacity-50"
            >
              Bỏ mã {voucher}
            </button>
          )}
        </div>
        {voucherInputError && (
          <p id={`seat-voucher-input-error-${departureId}`} role="alert" className="text-xs text-[#C62828]">{voucherInputError}</p>
        )}
        {!voucherInputError && checkingStepVoucher && (
          <p role="status" className="text-xs text-[#5C636A]">Đang kiểm tra mã {voucher}…</p>
        )}
        {!voucherInputError && currentStepQuote?.error && (
          <p id={`seat-voucher-quote-error-${departureId}`} role="alert" className="text-xs text-[#C62828]">{currentStepQuote.error}</p>
        )}
        {!voucherInputError && appliedStepFare && (
          <p role="status" className="text-xs font-semibold text-[#186734]">
            Đã áp dụng mã {appliedStepFare.voucher_code} (−{formatVnd(appliedStepFare.voucher_discount)}).
          </p>
        )}
        {!voucherInputError && voucher && (!canChoose || currentSelection.length === 0) && (
          <p role="status" className="text-xs font-semibold text-[#186734]">
            {canChoose
              ? `Đã lưu mã ${voucher}. Chọn ghế để tính mức giảm.`
              : `Đã lưu mã ${voucher}. Đăng nhập và chọn ghế để kiểm tra ưu đãi.`}
          </p>
        )}
      </form>
      {canAddSecondSeat && <p className="text-sm font-semibold text-forest-dark">Thêm 1 ghế để được giảm {tiers[0].percent}% theo nhóm.</p>}
      <p className="text-xs text-[#5C636A]">Ghế đang chọn chưa được giữ chỗ. Giá trị đơn hàng sẽ được xác nhận khi tạo hóa đơn.</p>
      <p className="text-sm">Vé đã mua không hủy, không hoàn và không chuyển chuyến.</p>
      <PassengerCheckout tripId={tripId} tripName={tripName} departureId={departureId} departureDate={departureDate} price={price}
        seats={passengerSeats} available={!loading && !error} departurePickups={departurePickups ?? currentSchedule?.data ?? undefined}
        voucher={voucher}
        onVoucherChange={next => {
          setVoucher(next);
          setVoucherDraft(next ?? "");
          setVoucherInputError("");
        }}
        onLockChange={locked => { setBookingLocked(locked); onBookingLockChange?.(locked); }}
        onConflict={() => { setLoading(true); setRevision(value => value + 1); }} />
    </div>
  );
}
