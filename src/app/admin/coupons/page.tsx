import { redirect } from "next/navigation";

export default function AdminCouponsPage() {
  redirect("/admin/promotions?type=voucher");
}
