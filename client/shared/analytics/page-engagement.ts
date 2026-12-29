const MAX_ACTIVE_SECONDS = 1800;

export type ScrollPercent = 0 | 25 | 50 | 75 | 100;

export type PageEngagementProps = {
  viewId: string;
  scrollPercent: ScrollPercent;
  activeSeconds: number;
};

type PageEngagementDeps = {
  now: () => number;
  createId: () => string;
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
  id: string;
  /** The path the view began on, which the report names. */
  path: string;
  currentPath: string;
  activeMs: number;
  visibleSince: number | null;
  scrollPercent: ScrollPercent;
  reported: Omit<PageEngagementProps, "viewId"> | null;
  isClosed: boolean;
};

/**
 * Measures one page view at a time. It reports when the page is hidden or
 * left, each time with the totals so far and only if they grew: a hidden tab
 * may be killed with no further event, so the last report has to be enough.
 * Active time counts only while the page is visible.
 */
export const createPageEngagement = ({
  now,
  createId,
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

  const reportGrowth = (current: View): void => {
    const totals = {
      scrollPercent: current.scrollPercent,
      activeSeconds: Math.min(
        Math.floor(current.activeMs / 1000),
        MAX_ACTIVE_SECONDS
      ),
    };
    const { reported } = current;
    const hasGrown =
      reported === null ||
      totals.scrollPercent > reported.scrollPercent ||
      totals.activeSeconds > reported.activeSeconds;
    if (hasGrown) {
      current.reported = totals;
      report(current.path, { viewId: current.id, ...totals });
    }
  };

  const leave = (): void => {
    if (!view || view.isClosed) {
      return;
    }
    pause();
    view.isClosed = true;
    reportGrowth(view);
  };

  const open = (path: string, isVisible: boolean): string => {
    leave();
    view = {
      id: createId(),
      path,
      currentPath: path,
      activeMs: 0,
      visibleSince: isVisible ? now() : null,
      scrollPercent: 0,
      reported: null,
      isClosed: false,
    };

    return view.id;
  };

  /** The id of the view the path belongs to. */
  const enter = (path: string, isVisible: boolean): string => {
    if (view && view.currentPath === path) {
      return view.id;
    }
    if (view && isSamePage(view.currentPath, path)) {
      view.currentPath = path;
      return view.id;
    }

    return open(path, isVisible);
  };

  const setVisible = (isVisible: boolean): void => {
    if (!view || view.isClosed) {
      return;
    }
    if (isVisible) {
      view.visibleSince ??= now();
      return;
    }
    pause();
    reportGrowth(view);
  };

  const recordScroll = (scrollPercent: ScrollPercent): void => {
    if (view && !view.isClosed && scrollPercent > view.scrollPercent) {
      view.scrollPercent = scrollPercent;
    }
  };

  /** `restart` opens a new view of a path already seen (back/forward cache). */
  return { enter, restart: open, leave, setVisible, recordScroll };
};
