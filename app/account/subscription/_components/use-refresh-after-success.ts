import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef } from "react";

/** The areas that show the subscription. */
const SUBSCRIPTION_AREA = /^\/(?:account|subscription)(?:\/|$)/;

/**
 * Re-renders the page once after a change that went through: when the dialog is
 * closed, or when it goes away without being closed (browser Back), so that no
 * stale page or layout stays behind.
 */
export const useRefreshAfterSuccess = (): {
  markSucceeded: () => void;
  refreshIfPending: () => void;
} => {
  const router = useRouter();
  const isPendingRef = useRef(false);
  const isMountedRef = useRef(true);

  const refreshIfPending = useCallback((): void => {
    if (isPendingRef.current) {
      isPendingRef.current = false;
      router.refresh();
    }
  }, [router]);

  const markSucceeded = useCallback((): void => {
    isPendingRef.current = true;
    // The answer came after the user had already left. A page outside the area
    // shows nothing of it, and refreshing a new chat would drop its draft.
    if (
      !isMountedRef.current &&
      SUBSCRIPTION_AREA.test(window.location.pathname)
    ) {
      refreshIfPending();
    }
  }, [refreshIfPending]);

  useEffect(() => {
    isMountedRef.current = true;

    return () => {
      isMountedRef.current = false;
      refreshIfPending();
    };
  }, [refreshIfPending]);

  return { markSucceeded, refreshIfPending };
};
