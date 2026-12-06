"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { signOut } from "next-auth/react";
import { LogOut, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { saveCustomerContact } from "@/lib/customer-profile-client";
import { customerProfileSchema, type CustomerProfileInput } from "@/schemas/auth";

export function CustomerProfile({ contact, email, joinedDate }: {
  contact: CustomerProfileInput;
  email: string;
  joinedDate: string;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(contact);
  const [fields, setFields] = useState<Partial<Record<keyof CustomerProfileInput, string>>>({});
  const [busy, setBusy] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");
    const parsed = customerProfileSchema.safeParse(draft);
    if (!parsed.success) {
      const invalid = parsed.error.flatten().fieldErrors;
      setFields({ full_name: invalid.full_name && "Nhập họ tên hợp lệ từ 2 đến 100 ký tự.",
        phone: invalid.phone && "Nhập số điện thoại từ 9 đến 15 chữ số. Có thể thêm dấu + ở đầu." });
      return;
    }
    setFields({});
    setBusy(true);
    try {
      await saveCustomerContact(parsed.data);
      setEditing(false);
      setSaved(true);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không thể lưu thông tin. Vui lòng thử lại.");
    } finally { setBusy(false); }
  }

  async function logout() {
    setSigningOut(true);
    setError("");
    try { await signOut({ callbackUrl: "/" }); }
    catch { setError("Không thể đăng xuất. Vui lòng thử lại."); setSigningOut(false); }
  }

  return (
    <section aria-labelledby="account-profile-title" className="min-w-0 rounded-lg border border-zinc-200 bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="account-profile-title" className="text-lg font-bold text-zinc-950">Thông tin cá nhân</h2>
        {!editing && <Button size="sm" variant="outline" onClick={() => { setDraft(contact); setSaved(false); setError(""); setFields({}); setEditing(true); }}>
          <Pencil aria-hidden="true" /> Chỉnh sửa
        </Button>}
      </div>
      {saved && <p role="status" className="mt-4 text-sm font-semibold text-[#186734]">Đã lưu thông tin cá nhân.</p>}
      {error && <p role="alert" className="mt-4 text-sm text-[#C62828]">{error}</p>}
      {editing ? (
        <form method="post" noValidate onSubmit={save} className="mt-5 space-y-4" aria-busy={busy}>
          <Input autoFocus id="profile-name" label="Họ và tên" autoComplete="name" maxLength={100} required disabled={busy}
            value={draft.full_name} error={fields.full_name} onChange={event => setDraft({ ...draft, full_name: event.target.value })} />
          <Input id="profile-phone" label="Số điện thoại" type="tel" autoComplete="tel" maxLength={16} required disabled={busy}
            value={draft.phone} error={fields.phone} onChange={event => setDraft({ ...draft, phone: event.target.value })} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="brand" isLoading={busy}>Lưu thông tin</Button>
            <Button variant="outline" disabled={busy} onClick={() => { setError(""); setEditing(false); }}>Hủy</Button>
          </div>
        </form>
      ) : <dl className="mt-4 divide-y divide-zinc-100 text-sm">
        <div className="py-3"><dt className="text-zinc-600">Họ và tên</dt><dd className="mt-1 font-semibold wrap-anywhere">{contact.full_name}</dd></div>
        <div className="py-3"><dt className="text-zinc-600">Số điện thoại</dt><dd className="mt-1 font-semibold">{contact.phone || "Chưa cập nhật"}</dd></div>
      </dl>}
      <dl className="divide-y divide-zinc-100 border-t border-zinc-100 text-sm">
        <div className="py-3"><dt className="text-zinc-600">Email đăng nhập</dt><dd className="mt-1 font-semibold wrap-anywhere">{email}</dd></div>
        <div className="py-3"><dt className="text-zinc-600">Ngày tham gia</dt><dd className="mt-1">{joinedDate}</dd></div>
      </dl>
      <Button variant="ghost" size="sm" className="mt-2 -ml-2" isLoading={signingOut} onClick={() => void logout()}>
        <LogOut aria-hidden="true" /> Đăng xuất
      </Button>
    </section>
  );
}
