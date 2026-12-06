import Link from "next/link";
import { ArrowRight, Ticket } from "lucide-react";

export function AccountTicketsEntry() {
  return <section aria-labelledby="account-tickets-title" className="min-w-0 rounded-lg border border-zinc-200 bg-white p-5 sm:p-6">
    <h2 id="account-tickets-title" className="flex items-center gap-2 text-lg font-bold text-zinc-950">
      <Ticket aria-hidden="true" className="size-5 text-[#186734]" /> Vé và hóa đơn của tôi
    </h2>
    <p className="mt-2 max-w-prose text-sm leading-6 text-zinc-600">Xem điểm đón, giờ khởi hành và mở mã QR để lên xe.</p>
    <Link href="/account/tickets" className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-[5px] border border-zinc-300 px-4 text-sm font-semibold hover:bg-zinc-50">
      Xem vé của tôi <ArrowRight aria-hidden="true" className="size-4" />
    </Link>
  </section>;
}
