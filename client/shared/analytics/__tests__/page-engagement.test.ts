import { describe, expect, it, vi } from "vitest";
import {
  createPageEngagement,
  toScrollPercent,
} from "@/client/shared/analytics/page-engagement";
import { isSamePage } from "@/client/shared/analytics/page-identity";

const setup = () => {
  const clock = { time: 0 };
  const report = vi.fn();
  const engagement = createPageEngagement({
    now: () => clock.time,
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

    expect(report).toHaveBeenCalledWith("/", {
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
