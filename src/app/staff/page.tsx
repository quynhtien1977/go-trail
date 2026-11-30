import { getRouteActor } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { redirect } from "next/navigation";
import { BackOfficeShell } from "@/components/accounts/back-office-shell";
import { StaffOperations } from "@/components/staff-ops/staff-operations";

export const dynamic = "force-dynamic";

export default async function StaffPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  let actor;
  try {
    actor = await getRouteActor("/staff");
  } catch (error) {
    if (error instanceof AppError && error.status === 401) {
      redirect("/staff/login?callbackUrl=/staff");
    }
    throw error;
  }

  const { tab } = await searchParams;
  return (
    <BackOfficeShell active={actor.role === "Admin" ? "operations" : "overview"} title="Vận hành chuyến">
      <div className="space-y-5">
        <h1 className="text-2xl font-bold sm:text-3xl">Vận hành chuyến</h1>
        <StaffOperations key={tab === "fleet" ? "fleet" : "default"} actorRole={actor.role} initialTab={tab === "fleet" ? "fleet" : undefined} />
      </div>
    </BackOfficeShell>
  );
}
