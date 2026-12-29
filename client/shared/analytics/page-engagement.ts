const MAX_ACTIVE_SECONDS = 1800;

export type ScrollPercent = 0 | 25 | 50 | 75 | 100;

export type PageEngagementProps = {
  scrollPercent: ScrollPercent;
  activeSeconds: number;
};

type PageEngagementDeps = {
  now: () => number;
  isSamePage: (previousPath: string, path: string) => boolean;
  report: (path: string, props: PageEngagementProps) => void;
};

type ScrollGeometry = {
  scrollTop: number;
  viewportHeight: number;
  pageHeight: number;
};

/** How far down the page has been seen, in quarters. */
export const toScrollPercent = ({
  scrollTop,
  viewportHeight,
  pageHeight,
}: ScrollGeometry): ScrollPercent => {
  if (pageHeight <= 0) {
    return 0;
  }
  // One pixel of slack: at the bottom, zoom leaves a fraction short.
  const ratio = (scrollTop + viewportHeight + 1) / pageHeight;

  return (Math.min(Math.max(Math.floor(ratio * 4), 0), 4) *
    25) as ScrollPercent;
};

type View = {
  /** The path the view began on, which the report names. */
  path: string;
  currentPath: string;
  activeMs: number;
  visibleSince: number | null;
  scrollPercent: ScrollPercent;
  isReported: boolean;
};

/**
 * Measures one page view at a time and reports it once, when it is left.
 * Active time counts only while the page is visible.
 */
export const createPageEngagement = ({
  now,
  isSamePage,
  report,
}: PageEngagementDeps) => {
  let view: View | null = null;

  const pause = (): void => {
    if (view && view.visibleSince !== null) {
      view.activeMs += now() - view.visibleSince;
      view.visibleSince = null;
    }
  };

  const leave = (): void => {
    if (!view || view.isReported) {
      return;
    }
    pause();
    view.isReported = true;
    report(view.path, {
      scrollPercent: view.scrollPercent,
      activeSeconds: Math.min(
        Math.floor(view.activeMs / 1000),
        MAX_ACTIVE_SECONDS
      ),
    });
  };

  const enter = (path: string, isVisible: boolean): void => {
    if (view?.currentPath === path) {
      return;
    }
    if (view && isSamePage(view.currentPath, path)) {
      view.currentPath = path;
      return;
    }
    leave();
    view = {
      path,
      currentPath: path,
      activeMs: 0,
      visibleSince: isVisible ? now() : null,
      scrollPercent: 0,
      isReported: false,
    };
  };

  const setVisible = (isVisible: boolean): void => {
    if (!isVisible) {
      pause();
      return;
    }
    if (view) {
      view.visibleSince ??= now();
    }
  };

  const recordScroll = (scrollPercent: ScrollPercent): void => {
    if (view && scrollPercent > view.scrollPercent) {
      view.scrollPercent = scrollPercent;
    }
  };

  return { enter, leave, setVisible, recordScroll };
};
