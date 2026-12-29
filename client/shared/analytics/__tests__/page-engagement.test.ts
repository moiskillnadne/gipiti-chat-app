import { describe, expect, it, vi } from "vitest";
import {
  createPageEngagement,
  toScrollPercent,
} from "@/client/shared/analytics/page-engagement";
import { isSamePage } from "@/client/shared/analytics/page-identity";

const setup = () => {
  const clock = { time: 0 };
  const report = vi.fn();
  let views = 0;
  const engagement = createPageEngagement({
    now: () => clock.time,
    createId: () => `view-${++views}`,
    isSamePage,
    report,
  });

  return { engagement, report, clock };
};

describe("page engagement", () => {
  it("counts only visible time and reports the deepest scroll on leave", () => {
    const { engagement, report, clock } = setup();
    engagement.enter("/", true);
    clock.time = 5000;
    engagement.setVisible(false);
    clock.time = 60_000;
    engagement.setVisible(true);
    clock.time = 62_500;
    engagement.recordScroll(75);
    engagement.recordScroll(25);

    engagement.leave();

    expect(report).toHaveBeenLastCalledWith("/", {
      viewId: "view-1",
      scrollPercent: 75,
      activeSeconds: 7,
    });
  });

  it("reports a view once, however it is left", () => {
    const { engagement, report } = setup();
    engagement.enter("/", true);

    engagement.leave();
    engagement.leave();
    engagement.enter("/models", true);

    expect(report).toHaveBeenCalledTimes(1);
  });

  it("reports the previous page when another one is entered", () => {
    const { engagement, report } = setup();
    engagement.enter("/", true);
    engagement.enter("/", true);
    expect(report).not.toHaveBeenCalled();

    engagement.enter("/models", true);

    expect(report).toHaveBeenCalledWith("/", expect.anything());
  });

  it("keeps a new chat getting its id as one view", () => {
    const { engagement, report } = setup();
    engagement.enter("/chat", true);

    engagement.enter("/chat/abc", true);

    expect(report).not.toHaveBeenCalled();
  });

  it("caps the active time at 30 minutes", () => {
    const { engagement, report, clock } = setup();
    engagement.enter("/", true);
    clock.time = 3_600_000;

    engagement.leave();

    expect(report.mock.calls[0][1].activeSeconds).toBe(1800);
  });
});

describe("reports while the page is hidden", () => {
  it("sends the totals so far, and again only once they grew", () => {
    // Arrange
    const { engagement, report, clock } = setup();
    engagement.enter("/", true);
    clock.time = 4000;

    // Act: hidden, back for no time, then five more seconds.
    engagement.setVisible(false);
    engagement.setVisible(true);
    engagement.setVisible(false);
    engagement.setVisible(true);
    clock.time = 9000;
    engagement.setVisible(false);
    engagement.leave();

    // Assert
    expect(report.mock.calls.map(([, props]) => props)).toEqual([
      { viewId: "view-1", scrollPercent: 0, activeSeconds: 4 },
      { viewId: "view-1", scrollPercent: 0, activeSeconds: 9 },
    ]);
  });

  it("reports a deeper scroll even with no more time", () => {
    // Arrange
    const { engagement, report } = setup();
    engagement.enter("/", true);
    engagement.setVisible(false);
    engagement.setVisible(true);
    engagement.recordScroll(50);

    // Act
    engagement.leave();

    // Assert
    expect(report).toHaveBeenCalledTimes(2);
  });

  it("starts a new view of the same path after a restore", () => {
    // Arrange
    const { engagement, report, clock } = setup();
    engagement.enter("/", true);
    engagement.leave();

    // Act
    const viewId = engagement.restart("/", true);
    clock.time = 3000;
    engagement.leave();

    // Assert
    expect(viewId).toBe("view-2");
    expect(report).toHaveBeenLastCalledWith("/", {
      viewId: "view-2",
      scrollPercent: 0,
      activeSeconds: 3,
    });
  });
});

describe("toScrollPercent", () => {
  it.each([
    [0, 800, 4000, 0],
    [200, 800, 4000, 25],
    [1200, 800, 4000, 50],
    [3199, 800, 4000, 100],
    [0, 800, 800, 100],
    [0, 800, 0, 0],
  ])(
    "at %d of %d/%d is %d",
    (scrollTop, viewportHeight, pageHeight, percent) => {
      expect(toScrollPercent({ scrollTop, viewportHeight, pageHeight })).toBe(
        percent
      );
    }
  );
});
