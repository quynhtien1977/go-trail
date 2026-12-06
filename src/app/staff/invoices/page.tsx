"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { BackOfficeShell } from "@/components/accounts/back-office-shell";
import { InvoiceManagementWorkspace } from "@/components/invoices/invoice-management-workspace";
import { staffInvoiceSource } from "@/lib/invoice-management-ui";

function parseInvoiceParam(raw: string | null): number | null {
  if (!raw || !/^[1-9]\d{0,9}$/.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed <= 2147483647 ? parsed : null;
}

function StaffInvoicesWorkspaceWithParams() {
  const searchParams = useSearchParams();
  const initialInvoiceId = parseInvoiceParam(searchParams.get("invoice"));
  return <InvoiceManagementWorkspace source={staffInvoiceSource} initialInvoiceId={initialInvoiceId} />;
}

export default function StaffInvoicesPage() {
  return (
    <BackOfficeShell active="invoices" title="Hóa đơn & vé">
      <Suspense fallback={<p role="status" className="py-12 text-center text-sm text-[#3D4E66]">Đang tải danh sách hóa đơn và vé…</p>}>
        <StaffInvoicesWorkspaceWithParams />
      </Suspense>
    </BackOfficeShell>
  );
}
