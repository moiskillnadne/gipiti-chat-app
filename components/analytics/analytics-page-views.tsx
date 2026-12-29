"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import {
  trackOnPath,
  trackPageView,
} from "@/client/shared/analytics/analytics";
import {
  createPageEngagement,
  toScrollPercent,
} from "@/client/shared/analytics/page-engagement";
import { isSamePage } from "@/client/shared/analytics/page-identity";

// The new page needs a moment to take its scroll position.
const FIRST_SCROLL_SAMPLE_MS = 1000;

const engagement = createPageEngagement({
  now: () => Date.now(),
  isSamePage,
  report: (path, props) => {
    trackOnPath(path, "page_engaged", props);
  },
});

const sampleScroll = (): void => {
  engagement.recordScroll(
    toScrollPercent({
      scrollTop: window.scrollY,
      viewportHeight: window.innerHeight,
      pageHeight: document.documentElement.scrollHeight,
    })
  );
};

export function AnalyticsPageViews(): null {
  const pathname = usePathname();

  useEffect(() => {
    const handleVisibility = (): void => {
      engagement.setVisible(document.visibilityState === "visible");
    };

    window.addEventListener("scroll", sampleScroll, { passive: true });
    window.addEventListener("pagehide", engagement.leave);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      window.removeEventListener("scroll", sampleScroll);
      window.removeEventListener("pagehide", engagement.leave);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  useEffect(() => {
    if (!pathname) {
      return;
    }
    engagement.enter(pathname, document.visibilityState === "visible");
    trackPageView(pathname);
    const sample = setTimeout(sampleScroll, FIRST_SCROLL_SAMPLE_MS);

    return () => clearTimeout(sample);
  }, [pathname]);

  return null;
}
