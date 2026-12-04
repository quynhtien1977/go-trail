import { LeaderShell } from "@/components/leader/leader-shell";
import { SupplyWorkspace } from "@/components/supplies/supply-workspace";
import { requireLeaderPage } from "../require-leader";

export const dynamic = "force-dynamic";

export default async function LeaderSuppliesPage({ searchParams }: { searchParams: Promise<{ departure?: string | string[] }> }) {
  const { departure } = await searchParams;
  const initialDeparture = typeof departure === "string" && /^[1-9]\d{0,9}$/.test(departure) ? departure : undefined;
  await requireLeaderPage(initialDeparture ? `/leader/supplies?departure=${initialDeparture}` : "/leader/supplies");
  return (
    <LeaderShell topBar={{ kind: "detail", title: "Vật tư theo chuyến", backHref: "/leader" }}>
      <SupplyWorkspace portal="leader" initialDeparture={initialDeparture} />
    </LeaderShell>
  );
}
