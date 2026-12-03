"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { BookingClientError, fetchFareQuote } from "@/lib/booking-client";
import { applyVoucherSelection } from "@/lib/booking-presentation";
import type { FareQuote } from "@/schemas/fare";

type AcceptVoucher = (code: string, quote: FareQuote) => void;

export function useVoucherEntry({ departureId, seatCount, voucher, enabled, userId }: {
  departureId: number; seatCount: number; voucher?: string; enabled: boolean; userId?: number;
}) {
  const [input, setInput] = useState({ voucher, draft: voucher ?? "", error: "" });
  const [checkingCode, setCheckingCode] = useState<string>();
  const request = useRef<AbortController | null>(null);

  if (input.voucher !== voucher) setInput({ voucher, draft: voucher ?? "", error: "" });

  // A response belongs to the account, departure and seat count that requested it.
  useLayoutEffect(() => () => request.current?.abort(), [departureId, seatCount, voucher, enabled, userId]);

  function edit(draft: string) {
    setInput({ voucher, draft, error: "" });
  }

  async function apply(accept: AcceptVoucher, onUnauthorized?: () => void) {
    if (!enabled || !seatCount || request.current) return;
    const next = applyVoucherSelection(voucher, input.draft);
    if (!next.voucher || next.error) {
      setInput({ ...input, error: next.error ?? "Nhập mã giảm giá." });
      return;
    }

    const controller = new AbortController();
    request.current = controller;
    setInput({ ...input, error: "" });
    setCheckingCode(next.voucher);
    try {
      const quote = await fetchFareQuote(departureId, seatCount, next.voucher, controller.signal);
      if (controller.signal.aborted) return;
      if (quote.fare.voucher_code !== next.voucher) throw new Error("Chưa xác nhận được mã giảm giá. Vui lòng thử lại.");
      setInput({ voucher: next.voucher, draft: next.draft, error: "" });
      accept(next.voucher, quote);
    } catch (cause) {
      if (controller.signal.aborted) return;
      if (cause instanceof BookingClientError && cause.status === 401) onUnauthorized?.();
      setInput({ ...input, error: cause instanceof Error ? cause.message : "Chưa kiểm tra được mã giảm giá." });
    } finally {
      request.current = null;
      setCheckingCode(undefined);
    }
  }

  return { draft: input.draft, error: input.error, edit, apply, checkingCode };
}

export function VoucherEntry({ id, entry, voucher, seatCount, disabled, rechecking, applied, activeError,
  onApply, onRemove, onUnauthorized }: {
  id: string; entry: ReturnType<typeof useVoucherEntry>; voucher?: string; seatCount: number;
  disabled: boolean; rechecking?: boolean; applied: boolean; activeError?: string;
  onApply: AcceptVoucher; onRemove: () => void; onUnauthorized?: () => void;
}) {
  const checking = entry.checkingCode ?? (rechecking ? voucher : undefined);
  const error = entry.error || activeError;
  const locked = disabled || !!entry.checkingCode;
  const canApply = !locked && seatCount > 0 && !!entry.draft.trim();

  return (
    <form className="space-y-2" onSubmit={event => {
      event.preventDefault();
      if (canApply) void entry.apply(onApply, onUnauthorized);
    }}>
      <label htmlFor={id} className="block text-sm font-bold">Mã giảm giá</label>
      <div className="flex gap-2">
        <input id={id} placeholder="Nhập mã giảm giá" className="min-h-11 min-w-0 flex-1 rounded-[5px] border border-neutral-400 px-3 text-sm"
          value={entry.draft} maxLength={24} disabled={disabled} readOnly={!!entry.checkingCode}
          onChange={event => entry.edit(event.target.value)} aria-invalid={entry.error ? true : undefined}
          aria-describedby={error ? `${id}-error` : !seatCount ? `${id}-hint` : undefined} />
        <button type="submit" disabled={!canApply}
          className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-[5px] border border-[#186734] px-3.5 py-2 text-sm font-bold text-[#186734] hover:bg-emerald-50 disabled:cursor-not-allowed disabled:border-neutral-300 disabled:bg-neutral-100 disabled:text-[#5C636A]">
          Áp dụng
        </button>
      </div>
      {error && <p id={`${id}-error`} role="alert" className="text-xs text-[#C62828]">{error}</p>}
      {checking && <p role="status" className="text-xs text-[#5C636A]">Đang kiểm tra mã {checking}…</p>}
      {voucher && <div className="flex flex-wrap items-center gap-x-4">
        {applied && <p role="status" className="min-w-0 break-words text-xs font-semibold text-[#186734]">Đã áp dụng mã {voucher}.</p>}
        <button type="button" disabled={locked} onClick={onRemove} aria-label={`Bỏ mã ${voucher}`}
          className="min-h-11 cursor-pointer text-sm font-semibold text-[#186734] underline underline-offset-4 disabled:cursor-not-allowed disabled:opacity-50">
          Bỏ mã
        </button>
      </div>}
      {!seatCount && <p id={`${id}-hint`} className="text-xs text-[#5C636A]">Chọn ghế để áp dụng mã giảm giá.</p>}
    </form>
  );
}
