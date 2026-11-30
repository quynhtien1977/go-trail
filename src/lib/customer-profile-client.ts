import type { CustomerProfileInput } from "@/schemas/auth";

async function requestContact(init?: RequestInit): Promise<CustomerProfileInput> {
  const response = await fetch("/api/account/me", { cache: "no-store", ...init });
  if (response.status === 401) throw new Error("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
  if (!response.ok) throw new Error("Không thể tải hoặc lưu thông tin tài khoản. Vui lòng thử lại.");
  const { data } = await response.json();
  if (typeof data?.full_name !== "string" || typeof data.phone !== "string") {
    throw new Error("Không lấy được họ tên và số điện thoại của tài khoản.");
  }
  return { full_name: data.full_name, phone: data.phone };
}

export function readCustomerContact(signal: AbortSignal) {
  return requestContact({ signal });
}

export function saveCustomerContact(input: CustomerProfileInput) {
  return requestContact({ method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
}
