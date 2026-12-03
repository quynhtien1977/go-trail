import "server-only";
import type { InvoiceStatus, TicketStatus } from "@/generated/prisma/client";

export function invoiceStatusAt(invoice: { status: InvoiceStatus; expires_at: Date }, at: Date): InvoiceStatus {
  return invoice.status === "Pending" && invoice.expires_at <= at ? "Expired" : invoice.status;
}

export function ticketStatusForInvoice(status: TicketStatus, invoiceStatus: InvoiceStatus): TicketStatus {
  return status === "Pending" && invoiceStatus === "Expired" ? "Cancelled" : status;
}
