"use client";

import { useEffect } from "react";
import { track } from "@/client/shared/analytics/analytics";
import { whenPageActivated } from "@/client/shared/analytics/prerender";
import {
  createSectionWatcher,
  isSectionInView,
} from "@/client/shared/analytics/section-watcher";

// Fine enough for a section many viewports tall to report its visible part.
const THRESHOLDS = Array.from({ length: 21 }, (_, step) => step / 20);

type SectionViewsProps = {
  /** The `page` prop of `section_viewed`. */
  page: string;
};

/**
 * Reports which `[data-section]` elements of the page were seen. Mount it
 * after the sections; one mount is one page view.
 */
export function SectionViews({ page }: SectionViewsProps): null {
  useEffect(() => {
    if (typeof IntersectionObserver !== "function") {
      return;
    }
    const watcher = createSectionWatcher((section) => {
      track("section_viewed", { page, section });
    });
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const section = entry.target.getAttribute("data-section");
          if (section) {
            watcher.update(
              section,
              entry.isIntersecting &&
                isSectionInView({
                  intersectionRatio: entry.intersectionRatio,
                  intersectionHeight: entry.intersectionRect.height,
                  viewportHeight: window.innerHeight,
                })
            );
          }
        }
      },
      { threshold: THRESHOLDS }
    );
    const handleVisibility = (): void => {
      watcher.setPageVisible(document.visibilityState === "visible");
    };

    const handlePageShow = (event: PageTransitionEvent): void => {
      if (event.persisted) {
        watcher.reset();
      }
    };

    const cancelStart = whenPageActivated(() => {
      handleVisibility();
      for (const element of document.querySelectorAll("[data-section]")) {
        observer.observe(element);
      }
    });
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("pageshow", handlePageShow);

    return () => {
      cancelStart();
      window.removeEventListener("pageshow", handlePageShow);
      document.removeEventListener("visibilitychange", handleVisibility);
      observer.disconnect();
      watcher.dispose();
    };
  }, [page]);

  return null;
}
