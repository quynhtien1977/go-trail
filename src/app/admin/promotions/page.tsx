import { redirect } from "next/navigation";
import { BackOfficeShell } from "@/components/accounts/back-office-shell";
import { PromotionsWorkspace } from "@/components/admin/promotions-workspace";
import { getRouteActor } from "@/server/auth/session";
import { promotionStatuses, promotionTypes } from "@/schemas/promotions";
import { AppError } from "@/server/errors";
import { promotionService } from "@/server/services/promotions";

export const metadata = { title: "Khuyến mãi — GoTrail" };
export const dynamic = "force-dynamic";

export default async function PromotionsPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const type = promotionTypes.find(value => value === params.type);
  const status = promotionStatuses.find(value => value === params.status);
  const page = typeof params.page === "string" && /^[1-9]\d{0,3}$/.test(params.page) ? Number(params.page) : 1;
  const edit = params.edit === "sale" || params.edit === "group" || params.edit === "voucher" ? params.edit : undefined;
  const id = typeof params.id === "string" && /^[1-9]\d{0,9}$/.test(params.id) && Number(params.id) <= 2147483647 ? Number(params.id) : undefined;
  const filters = new URLSearchParams();
  if (q) filters.set("q", q);
  if (type) filters.set("type", type);
  if (status) filters.set("status", status);
  if (page > 1) filters.set("page", String(page));
  let actor;
  try {
    actor = await getRouteActor("/admin");
  } catch (error) {
    if (error instanceof AppError && error.status === 401) {
      if (edit && id) { filters.set("edit", edit); filters.set("id", String(id)); }
      redirect("/staff/login?callbackUrl=" + encodeURIComponent("/admin/promotions?" + filters));
    }
    throw error;
  }
  const result = await promotionService.listPromotions(actor, { q, type, status, page });
  return <BackOfficeShell active="promotions" title="Khuyến mãi">
    <PromotionsWorkspace key={filters.toString()} data={result} filters={filters.toString()}
      initialEdit={edit && id ? { kind: edit, id } : undefined} />
  </BackOfficeShell>;
}
