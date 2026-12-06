"use client";

import { Trash2 } from "lucide-react";
import { deleteAccount } from "@/lib/customer-account-ui";
import { Dialog, Notice, Spinner, buttonDanger, buttonOutline } from "./ui-parts";
import { useAccountSubmit } from "./use-account-submit";

export function RemoveAccountDialog({ account, onClose, onDone }: {
  account: { user_id: number; full_name: string; email: string };
  onClose: () => void;
  onDone: () => void;
}) {
  const { busy, failure, run } = useAccountSubmit("delete");

  return (
    <Dialog title="Xóa tài khoản" labelledBy="delete-account-title" busy={busy} onClose={onClose} actions={<>
      <button type="button" className={buttonOutline} disabled={busy} onClick={onClose}>Hủy</button>
      <button type="button" className={buttonDanger} disabled={busy} onClick={() => run(async () => {
        await deleteAccount(account.user_id);
        onDone();
      })}>
        {busy ? <Spinner /> : <Trash2 aria-hidden="true" className="size-4" />} Xóa
      </button>
    </>}>
      <p className="wrap-anywhere text-sm">Tài khoản <strong>{account.full_name}</strong> ({account.email}) sẽ biến mất khỏi danh sách và mất quyền đăng nhập. Lịch sử giao dịch vẫn được lưu.</p>
      {failure && <Notice tone="danger" title={failure.title}>{failure.detail}</Notice>}
    </Dialog>
  );
}
