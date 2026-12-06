"use client";

import { useId, useState } from "react";
import { Dialog, Notice, Spinner, buttonDanger, buttonOutline } from "@/components/accounts/ui-parts";

export function RemoveWarehouseRecordDialog({ title, description, conflictMessage, onClose, onRemove }: {
  title: string;
  description: string;
  conflictMessage: string;
  onClose: () => void;
  onRemove: () => Promise<void>;
}) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function confirm() {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      await onRemove();
    } catch (cause) {
      const conflict = cause instanceof Error && "status" in cause && cause.status === 409;
      setError(conflict ? conflictMessage : cause instanceof Error ? cause.message : "Vui lòng thử lại.");
      setBusy(false);
    }
  }

  return <Dialog title={title} labelledBy={id} busy={busy} onClose={onClose} actions={<>
    <button type="button" className={buttonOutline} disabled={busy} onClick={onClose}>Hủy</button>
    <button type="button" className={buttonDanger} disabled={busy} onClick={confirm}>{busy && <Spinner />} Xóa</button>
  </>}>
    <p className="wrap-anywhere text-sm text-[#3D4E66]">{description}</p>
    {error && <Notice tone="danger" title={error} />}
  </Dialog>;
}
