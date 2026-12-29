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

const NO_MARKS = { isForced: false, isFallback: false };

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
    reportLandingExposure("old", { isForced: false, isFallback: true });

    // Assert
    expect(setExperiment).not.toHaveBeenCalled();
    expect(track).toHaveBeenCalledWith(
      "experiment_viewed",
      expect.objectContaining({ variant: "old", isFallback: true })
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
  const FALLBACK = "gipiti_landing_fallback=1";
  const FORCED = "gipiti_landing_forced=1";

  it.each([
    ["the split", "old", "a=1", { isForced: false, isFallback: false }],
    ["a preview", "new", FORCED, { isForced: true, isFallback: false }],
    ["a failed flag", "old", FALLBACK, { isForced: false, isFallback: true }],
    [
      "the new page despite a stale mark",
      "new",
      FALLBACK,
      { isForced: false, isFallback: false },
    ],
    [
      "a preview despite a stale mark",
      "old",
      `${FORCED}; ${FALLBACK}`,
      { isForced: true, isFallback: false },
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
