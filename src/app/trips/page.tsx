import type { Metadata } from "next";
import { AllTrips } from "@/components/catalog/all-trips";
import { BackLink } from "@/components/ui/back-link";
import { Footer } from "@/components/ui/footer";
import { Navbar } from "@/components/ui/navbar";

export const metadata: Metadata = {
  title: "Danh sách tuyến trekking | Go-Trail",
  description: "Khám phá các cung trekking có xe đưa đón khứ hồi và Leader dẫn đoàn.",
};

export default function TripsPage() {
  return (
    <div className="flex min-h-screen flex-col bg-[#F8F9FA] text-[#212529]">
      <Navbar />
      <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 pb-16 pt-[134px] sm:px-6 lg:px-8">
        <BackLink href="/" className="mb-1">Về trang chủ</BackLink>
        <h1 className="mb-6 text-3xl font-extrabold tracking-tight text-black sm:text-4xl">Danh sách tuyến trekking</h1>
        <AllTrips />
      </main>
      <Footer />
    </div>
  );
}
