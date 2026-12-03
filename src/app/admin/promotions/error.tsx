"use client";

export default function PromotionsError({ reset }: { reset: () => void }) {
  return <section role="alert" className="mx-auto max-w-xl space-y-4 p-6">
    <h1 className="text-xl font-bold">Không tải được danh sách khuyến mãi</h1>
    <button onClick={reset} className="min-h-11 rounded bg-brand-yellow px-4 font-bold">Thử lại</button>
  </section>;
}
