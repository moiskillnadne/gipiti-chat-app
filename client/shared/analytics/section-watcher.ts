const SEEN_DELAY_MS = 1000;

type Intersection = {
  intersectionRatio: number;
  intersectionHeight: number;
  viewportHeight: number;
};

/** Half of the section is visible, or it fills half of the viewport. */
export const isSectionInView = ({
  intersectionRatio,
  intersectionHeight,
  viewportHeight,
}: Intersection): boolean =>
  intersectionRatio >= 0.5 ||
  (viewportHeight > 0 && intersectionHeight >= viewportHeight * 0.5);

/**
 * Reports a section once, after it has stayed in view for a second while the
 * page was visible.
 */
export const createSectionWatcher = (onSeen: (section: string) => void) => {
  const inView = new Set<string>();
  const seen = new Set<string>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  let isPageVisible = true;

  const stop = (section: string): void => {
    clearTimeout(timers.get(section));
    timers.delete(section);
  };

  const start = (section: string): void => {
    if (!isPageVisible || seen.has(section) || timers.has(section)) {
      return;
    }
    timers.set(
      section,
      setTimeout(() => {
        timers.delete(section);
        seen.add(section);
        onSeen(section);
      }, SEEN_DELAY_MS)
    );
  };

  const update = (section: string, isInView: boolean): void => {
    if (isInView) {
      inView.add(section);
      start(section);
      return;
    }
    inView.delete(section);
    stop(section);
  };

  const setPageVisible = (isVisible: boolean): void => {
    isPageVisible = isVisible;
    for (const section of inView) {
      if (isVisible) {
        start(section);
      } else {
        stop(section);
      }
    }
  };

  /** A new view of the same page: every section counts again. */
  const reset = (): void => {
    dispose();
    timers.clear();
    seen.clear();
    for (const section of inView) {
      start(section);
    }
  };

  const dispose = (): void => {
    for (const section of timers.keys()) {
      stop(section);
    }
  };

  return { update, setPageVisible, reset, dispose };
};
