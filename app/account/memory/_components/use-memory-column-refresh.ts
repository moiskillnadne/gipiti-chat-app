"use client";

import { useRouter } from "next/navigation";
import { useCallback } from "react";

const ACCOUNT_PATH_REGEX = /^\/account(\/|$)/;

/**
 * The column counts the facts and is rendered on the server. A forget may be
 * sent after the visitor has left the account, where there is nothing to read
 * again.
 */
export const useMemoryColumnRefresh = (): (() => void) => {
  const router = useRouter();

  return useCallback((): void => {
    if (ACCOUNT_PATH_REGEX.test(window.location.pathname)) {
      router.refresh();
    }
  }, [router]);
};
