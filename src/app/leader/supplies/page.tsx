import { LeaderShell } from "@/components/leader/leader-shell";
import { SupplyWorkspace } from "@/components/supplies/supply-workspace";
import { requireLeaderPage } from "../require-leader";

export const dynamic = "force-dynamic";

export default async function LeaderSuppliesPage() {
  await requireLeaderPage("/leader/supplies");
  return (
    <LeaderShell topBar={{ kind: "detail", title: "Vật tư theo chuyến", backHref: "/leader" }}>
      <SupplyWorkspace portal="leader" />
    </LeaderShell>
  );
}
