"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef } from "react";

export type ColumnRefresh = {
  refreshNow: () => void;
  /** A key was made; its secret is still on screen. */
  markCreated: () => void;
  refreshIfCreated: () => void;
};

/**
 * The column names the number of active keys and is rendered on the server, so
 * it is read again after a change. After a create that waits until the secret
 * dialog is gone: the secret lives only there.
 */
export const useColumnRefresh = (): ColumnRefresh => {
  const router = useRouter();
  const hasUnshownKey = useRef(false);

  const refreshNow = useCallback((): void => router.refresh(), [router]);
  const markCreated = useCallback((): void => {
    hasUnshownKey.current = true;
  }, []);
  const refreshIfCreated = useCallback((): void => {
    if (hasUnshownKey.current) {
      hasUnshownKey.current = false;
      router.refresh();
    }
  }, [router]);

  // Leaving with the dialog still open closes it too.
  useEffect(() => refreshIfCreated, [refreshIfCreated]);

  return { refreshNow, markCreated, refreshIfCreated };
};
