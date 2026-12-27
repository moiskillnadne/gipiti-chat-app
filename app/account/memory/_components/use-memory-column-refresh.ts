"use client";

import { useRouter } from "next/navigation";
import { useCallback } from "react";

const ACCOUNT_PATH_REGEX = /^\/account(\/|$)/;

/**
 * The column counts the facts and is rendered on the server. A forget may be
 * sent after the visitor has left the account, where there is nothing to read
 * again. A server refresh that cannot fetch reloads the page, so none is asked
 * offline; in a hidden tab it waits until the tab is seen again.
 */
export const useMemoryColumnRefresh = (): (() => void) => {
  const router = useRouter();
  const refresh = useCallback((): void => {
    if (navigator.onLine && ACCOUNT_PATH_REGEX.test(window.location.pathname)) {
      router.refresh();
    }
  }, [router]);

  return useCallback((): void => {
    if (document.visibilityState === "hidden") {
      // The next change is to visible. One listener is added only once.
      document.addEventListener("visibilitychange", refresh, { once: true });
      return;
    }
    refresh();
  }, [refresh]);
};
