import Link from "next/link";
import { BackLink } from "@/components/ui/back-link";
import { Navbar } from "@/components/ui/navbar";

export default function NotFound() {
  return (
    <div className="min-h-dvh bg-white text-neutral-900">
      <Navbar />
      <main className="mx-auto max-w-xl px-5 pb-16 pt-40 text-center">
        <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Không tìm thấy trang</h1>
        <p className="mt-3 text-sm leading-relaxed text-neutral-600">Đường dẫn có thể đã đổi hoặc trang đã ngừng hoạt động.</p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-4">
          <BackLink href="/">Về trang chủ</BackLink>
          <Link href="/trips" className="inline-flex min-h-11 items-center rounded-md bg-[#FEBB02] px-4 text-sm font-bold text-black hover:bg-[#E5A800]">
            Xem danh sách tuyến
          </Link>
        </div>
      </main>
    </div>
  );
}
