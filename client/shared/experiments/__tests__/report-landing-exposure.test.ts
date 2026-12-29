import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setExperiment, track } from "@/client/shared/analytics/analytics";
import {
  readLandingExposureMarks,
  reportLandingExposure,
} from "@/client/shared/experiments/report-landing-exposure";

vi.mock("@/client/shared/analytics/analytics", () => ({
  setExperiment: vi.fn(),
  track: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const NO_MARKS = { isForced: false, fallbackReason: null };

describe("reportLandingExposure", () => {
  it("sets the variant, then records the exposure", () => {
    // Arrange
    vi.stubGlobal("document", { cookie: "", prerendering: false });

    // Act
    reportLandingExposure("new", NO_MARKS);

    // Assert
    expect(setExperiment).toHaveBeenCalledWith("landing_v2", "new");
    expect(track).toHaveBeenCalledWith("experiment_viewed", {
      experiment: "landing_v2",
      variant: "new",
      isForced: false,
      isFallback: false,
    });
    expect(vi.mocked(setExperiment).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(track).mock.invocationCallOrder[0] ?? 0
    );
  });

  it("records a fallback without putting the tab in the old half", () => {
    // Arrange
    vi.stubGlobal("document", { cookie: "", prerendering: false });

    // Act
    reportLandingExposure("old", {
      isForced: false,
      fallbackReason: "not_asked",
    });

    // Assert
    expect(setExperiment).not.toHaveBeenCalled();
    expect(track).toHaveBeenCalledWith(
      "experiment_viewed",
      expect.objectContaining({
        variant: "old",
        isFallback: true,
        fallbackReason: "not_asked",
      })
    );
  });

  it("records nothing for a page that is only prerendered", () => {
    // Arrange
    const documentStub = Object.assign(new EventTarget(), {
      cookie: "",
      prerendering: true,
    });
    vi.stubGlobal("document", documentStub);

    // Act
    reportLandingExposure("old", NO_MARKS);

    // Assert
    expect(track).not.toHaveBeenCalled();
  });
});

describe("readLandingExposureMarks", () => {
  const FALLBACK = "gipiti_landing_fallback=flag_failed";
  const FORCED = "gipiti_landing_forced=1";

  it.each([
    ["the split", "old", "a=1", { isForced: false, fallbackReason: null }],
    ["a preview", "new", FORCED, { isForced: true, fallbackReason: null }],
    [
      "a failed flag",
      "old",
      FALLBACK,
      { isForced: false, fallbackReason: "flag_failed" },
    ],
    [
      "the new page despite a stale mark",
      "new",
      FALLBACK,
      { isForced: false, fallbackReason: null },
    ],
    [
      "a preview despite a stale mark",
      "old",
      `${FORCED}; ${FALLBACK}`,
      { isForced: true, fallbackReason: null },
    ],
  ] as const)("reads %s", (...[, variant, cookie, expected]) => {
    // Arrange
    vi.stubGlobal("document", { cookie });

    // Act
    const marks = readLandingExposureMarks(variant);

    // Assert
    expect(marks).toEqual(expected);
  });
});
