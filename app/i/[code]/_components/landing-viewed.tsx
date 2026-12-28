"use client";

import { useEffect, useRef } from "react";
import { track } from "@/client/shared/analytics/analytics";

/** Reports the invitation once per page view. */
export function LandingViewed(): null {
  const hasReported = useRef(false);

  useEffect(() => {
    if (!hasReported.current) {
      hasReported.current = true;
      track("referral_landing_viewed");
    }
  }, []);

  return null;
}
