import { getRouteActor } from "@/server/auth/session";
import { accountsService } from "@/server/services/accounts";
import { AppError } from "@/server/errors";
import { redirect } from "next/navigation";
import Link from "next/link";
import { Navbar } from "@/components/ui/navbar";
import { Footer } from "@/components/ui/footer";
import { CustomerProfile } from "@/components/accounts/customer-profile";
import { AccountTicketsEntry } from "@/components/payments/account-tickets-entry";

export const dynamic = "force-dynamic";

export default async function AccountPage() {
  let actor;
  try {
    actor = await getRouteActor("/account");
  } catch (error) {
    if (error instanceof AppError && error.status === 401) {
      redirect("/login?callbackUrl=/account");
    }
    throw error;
  }

  const user = await accountsService.readCurrentPortalProfile(actor);

  return (
    <div className="min-h-screen flex flex-col bg-[#F8F9FA] text-[#212529]">
      <Navbar />

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pt-[126px] pb-12 sm:px-6 sm:pt-[142px] sm:pb-16">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-zinc-200 pb-5">
          <h1 className="text-2xl font-bold tracking-tight text-zinc-950 sm:text-3xl">Tài khoản của tôi</h1>
          <Link href="/trips"
            className="inline-flex min-h-11 items-center justify-center rounded-[5px] bg-[#FEBB02] px-4 py-2 text-sm font-bold text-black hover:bg-[#E5A800]">
            Tìm chuyến đi
          </Link>
        </header>
        <div className="mt-6 grid items-start gap-5 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <AccountTicketsEntry />
          <CustomerProfile contact={{ full_name: user.full_name, phone: user.phone }} email={user.email}
            joinedDate={new Date(user.created_at).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })} />
        </div>
      </main>
      <Footer />
    </div>
  );
}
