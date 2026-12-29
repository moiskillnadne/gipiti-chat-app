import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createSectionWatcher,
  isSectionInView,
} from "@/client/shared/analytics/section-watcher";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the section watcher", () => {
  it("reports a section once, after a second in view", () => {
    const onSeen = vi.fn();
    const watcher = createSectionWatcher(onSeen);

    watcher.update("hero", true);
    vi.advanceTimersByTime(999);
    expect(onSeen).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    watcher.update("hero", false);
    watcher.update("hero", true);
    vi.advanceTimersByTime(2000);

    expect(onSeen.mock.calls).toEqual([["hero"]]);
  });

  it("does not report a section scrolled past", () => {
    const onSeen = vi.fn();
    const watcher = createSectionWatcher(onSeen);

    watcher.update("faq", true);
    vi.advanceTimersByTime(500);
    watcher.update("faq", false);
    vi.advanceTimersByTime(2000);

    expect(onSeen).not.toHaveBeenCalled();
  });

  it("waits while the page is hidden", () => {
    const onSeen = vi.fn();
    const watcher = createSectionWatcher(onSeen);
    watcher.update("cta", true);

    watcher.setPageVisible(false);
    vi.advanceTimersByTime(5000);
    expect(onSeen).not.toHaveBeenCalled();
    watcher.setPageVisible(true);
    vi.advanceTimersByTime(1000);

    expect(onSeen).toHaveBeenCalledWith("cta");
  });
});

describe("a new view of the same page", () => {
  it("reports the sections in view again after a reset", () => {
    // Arrange
    const onSeen = vi.fn();
    const watcher = createSectionWatcher(onSeen);
    watcher.update("hero", true);
    vi.advanceTimersByTime(1000);

    // Act
    watcher.reset();
    vi.advanceTimersByTime(1000);

    // Assert
    expect(onSeen).toHaveBeenCalledTimes(2);
  });
});

describe("isSectionInView", () => {
  it.each([
    ["half of the section", 0.5, 100, true],
    ["half of the viewport", 0.2, 400, true],
    ["a sliver", 0.2, 399, false],
  ])("answers for %s", (_label, ratio, height, expected) => {
    expect(
      isSectionInView({
        intersectionRatio: ratio,
        intersectionHeight: height,
        viewportHeight: 800,
      })
    ).toBe(expected);
  });
});
