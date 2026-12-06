"use client";

import { useRef, useState } from "react";
import { AccountClientError, describeFailure, type AccountMutation, type Failure } from "@/lib/customer-account-ui";

export function useAccountSubmit(action: AccountMutation) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const inFlight = useRef(false);

  async function run(task: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setFailure(null);
    try {
      await task();
    } catch (cause) {
      const error = cause instanceof AccountClientError ? cause : new AccountClientError(0, "NETWORK_ERROR", "");
      setFailure(describeFailure(error.code, error.status, action));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return { busy, failure, run };
}
