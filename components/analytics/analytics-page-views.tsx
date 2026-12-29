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
import { whenPageActivated } from "@/client/shared/analytics/prerender";
import { trackSignInResult } from "@/client/shared/analytics/track-sign-in-result";

// The new page needs a moment to take its scroll position.
const FIRST_SCROLL_SAMPLE_MS = 1000;

const engagement = createPageEngagement({
  now: () => Date.now(),
  createId: () => crypto.randomUUID(),
  isSamePage,
  report: (path, props) => {
    trackOnPath(path, "page_engaged", props);
  },
});

const isVisible = (): boolean => document.visibilityState === "visible";

const sampleScroll = (): void => {
  engagement.recordScroll(
    toScrollPercent({
      scrollTop: window.scrollY,
      viewportHeight: window.innerHeight,
      pageHeight: document.documentElement.scrollHeight,
    })
  );
};

const handleVisibility = (): void => {
  if (!isVisible()) {
    sampleScroll();
  }
  engagement.setVisible(isVisible());
};

const handlePageHide = (): void => {
  sampleScroll();
  engagement.leave();
};

// A page back from the back/forward cache is viewed again.
const handlePageShow = (event: PageTransitionEvent): void => {
  if (!event.persisted) {
    return;
  }
  const path = window.location.pathname;
  const viewId = engagement.restart(path, isVisible());
  trackPageView(path, { viewId, isRestored: true });
  setTimeout(sampleScroll, FIRST_SCROLL_SAMPLE_MS);
};

export function AnalyticsPageViews(): null {
  const pathname = usePathname();

  // How a sign-in through a service ended, once per page load.
  useEffect(() => {
    trackSignInResult();
  }, []);

  useEffect(() => {
    window.addEventListener("scroll", sampleScroll, { passive: true });
    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("pageshow", handlePageShow);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      window.removeEventListener("scroll", sampleScroll);
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("pageshow", handlePageShow);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  useEffect(() => {
    if (!pathname) {
      return;
    }
    let sample: ReturnType<typeof setTimeout> | undefined;
    const cancelStart = whenPageActivated(() => {
      const viewId = engagement.enter(pathname, isVisible());
      trackPageView(pathname, { viewId });
      sample = setTimeout(sampleScroll, FIRST_SCROLL_SAMPLE_MS);
    });

    return () => {
      cancelStart();
      clearTimeout(sample);
    };
  }, [pathname]);

  return null;
}
