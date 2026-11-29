import Link from "next/link";
import Image from "next/image";
import { Navbar } from "@/components/ui/navbar";
import { Footer } from "@/components/ui/footer";
import { getLegacyMediaUrl } from "@/lib/legacy-media";

export const metadata = {
  title: "Giới thiệu Go Trail — Về Chúng Tôi",
  description: "Khám phá sứ mệnh và hành trình của Go Trail kết nối cộng đồng yêu thiên nhiên qua các chuyến bus trekking cuối tuần.",
};

export default function AboutUsPage() {
  return (
    <div className="min-h-screen flex flex-col bg-white text-[#212529] font-sans antialiased">
      <Navbar />

      <main className="flex-1 pt-[102px]">
        {/* Banner Header */}
        <section className="bg-black text-white py-20 px-4 text-center relative overflow-hidden">
          <div className="max-w-[1000px] mx-auto space-y-4">
            <span className="inline-block px-4 py-1 rounded-full bg-[#FEBB02] text-black text-xs font-black uppercase tracking-wider">
              About Go Trail
            </span>
            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold text-white tracking-tight">
              KẾT NỐI BẠN VỚI NHỮNG HÀNH TRÌNH XANH
            </h1>
            <p className="text-neutral-400 text-base sm:text-lg max-w-2xl mx-auto leading-relaxed">
              Go Trail ra đời để mang đến những chuyến xe bus kết nối bạn với những cung đường dã ngoại – nơi bạn có thể hít thở không khí trong lành, vận động cơ thể và tìm lại năng lượng tái tạo.
            </p>
          </div>
        </section>

        {/* Story Section */}
        <section className="py-[95px] max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-6 space-y-6 text-neutral-700 text-base leading-relaxed">
              <h2 className="text-2xl sm:text-3xl font-extrabold text-black">
                Câu chuyện Go Trail
              </h2>
              <p>
                Bạn có tin vào những cung trails giữa thiên nhiên mang lại khả năng tái tạo năng lượng? Bạn tìm kiếm một ngày để bước lên những cung trails, được hồi phục sau những nhịp đập hối hả của công việc và được thấy nguồn cảm hứng mới?
              </p>
              <p>
                Go Trail không chỉ là một hành trình di chuyển bằng xe bus thông thường. Chúng tôi mong muốn xây dựng một thói quen mới cho cộng đồng – nơi cuối tuần không còn bó hẹp trong những quán cà phê hay màn hình điện thoại.
              </p>
              <p>
                Mà là những bước chân trên những con đường mòn, những cuộc trò chuyện bên rừng cây, và những khoảnh khắc thực sự thuộc về chính mình với sự đồng hành an toàn từ Leader 1:15.
              </p>
            </div>

            <div className="lg:col-span-6">
              <div className="rounded-2xl overflow-hidden shadow-xl border border-neutral-200">
                <Image
                  src={getLegacyMediaUrl("shared-bus-background")}
                  alt="Go Trail Community"
                  width={1600}
                  height={900}
                  className="w-full h-auto object-cover"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Why Choose Section (Reusing tokens & icons) */}
        <section className="py-[95px] bg-[#EEEEEE]">
          <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="text-center mb-14">
              <h2 className="text-2xl sm:text-3xl font-extrabold text-black uppercase tracking-tight">
                TẠI SAO NÊN CHỌN GO TRAIL
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 text-center">
              <div className="bg-white p-6 rounded-2xl shadow-sm space-y-3 flex flex-col items-center">
                <img src="/ref/i-lichtrinh.svg" alt="Lịch trình" className="w-16 h-16" />
                <h3 className="font-bold text-lg text-black">Không lo lịch trình</h3>
                <p className="text-xs text-neutral-600 leading-relaxed">
                  Chỉ cần đặt vé, lên xe và tận hưởng chuyến đi, không cần tự lái hay lo tìm đường.
                </p>
              </div>

              <div className="bg-white p-6 rounded-2xl shadow-sm space-y-3 flex flex-col items-center">
                <img src="/ref/i-cauchuyen.svg" alt="Câu chuyện" className="w-16 h-16" />
                <h3 className="font-bold text-lg text-black">Mỗi tuần một câu chuyện</h3>
                <p className="text-xs text-neutral-600 leading-relaxed">
                  Mỗi tuyến trail là một trải nghiệm riêng biệt với cảnh sắc và những người bạn mới.
                </p>
              </div>

              <div className="bg-white p-6 rounded-2xl shadow-sm space-y-3 flex flex-col items-center">
                <img src="/ref/i-car.svg" alt="Xe bus khứ hồi" className="w-16 h-16" />
                <h3 className="font-bold text-lg text-black">Xe bus khứ hồi</h3>
                <p className="text-xs text-neutral-600 leading-relaxed">
                  Xe đưa đón khứ hồi tại các điểm hẹn cố định, tiện nghi và đảm bảo an toàn suốt hành trình.
                </p>
              </div>

              <div className="bg-white p-6 rounded-2xl shadow-sm space-y-3 flex flex-col items-center">
                <img src="/ref/i-thoiquensong.svg" alt="Thói quen" className="w-16 h-16" />
                <h3 className="font-bold text-lg text-black">Thói quen sống xanh</h3>
                <p className="text-xs text-neutral-600 leading-relaxed">
                  Cuối tuần kết nối thiên nhiên, vận động cơ thể và làm mới tinh thần tích cực.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* CTA Section */}
        <section className="py-20 text-center bg-white">
          <div className="max-w-[800px] mx-auto px-4 space-y-6">
            <h2 className="text-2xl sm:text-3xl font-extrabold text-black">
              Sẵn sàng cho chuyến dã ngoại cuối tuần này?
            </h2>
            <p className="text-neutral-600 text-base">
              Đặt vé ngay để giữ chỗ trên chuyến xe bus gần nhất cùng Go Trail.
            </p>
            <div className="pt-2">
              <Link
                href="/#system-trailbus"
                className="inline-block px-8 py-3.5 rounded-full bg-[#FEBB02] hover:bg-[#E5A800] text-black font-extrabold text-sm uppercase tracking-wider transition-transform hover:scale-105 shadow-md"
              >
                Khám phá các tuyến xe
              </Link>
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
