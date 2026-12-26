"use client";

import { useEffect } from "react";
import { useSWRConfig } from "swr";

import { BILLING_BALANCE_SWR_KEY } from "@/client/shared/api/swr-keys";

// A return to the tab fires both events, and one request is enough.
const MIN_REREAD_INTERVAL_MS = 5000;

/**
 * Re-reads the shared balance when the user comes back to the window. SWR's
 * `revalidateOnFocus` cannot do it: for one key only the hook that mounted
 * first is asked, and that is the composer's banner, which has it off.
 */
export const useRereadBalanceOnReturn = (): void => {
  const { mutate } = useSWRConfig();

  useEffect(() => {
    let lastReadAt = 0;
    const reread = (): void => {
      const now = Date.now();
      if (
        document.visibilityState !== "visible" ||
        now - lastReadAt < MIN_REREAD_INTERVAL_MS
      ) {
        return;
      }
      lastReadAt = now;
      mutate(BILLING_BALANCE_SWR_KEY);
    };
    window.addEventListener("focus", reread);
    document.addEventListener("visibilitychange", reread);

    return () => {
      window.removeEventListener("focus", reread);
      document.removeEventListener("visibilitychange", reread);
    };
  }, [mutate]);
};
