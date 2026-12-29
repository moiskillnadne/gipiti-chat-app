import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setExperiment, track } from "@/client/shared/analytics/analytics";
import { reportLandingExposure } from "@/client/shared/experiments/report-landing-exposure";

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

describe("reportLandingExposure", () => {
  it.each([
    ["the split", "a=1", false],
    ["a preview", "a=1; gipiti_landing_forced=1", true],
  ])(
    "sets the variant, then records an exposure from %s",
    (_label, cookie, isForced) => {
      // Arrange
      vi.stubGlobal("document", { cookie, prerendering: false });

      // Act
      reportLandingExposure("new");

      // Assert
      expect(setExperiment).toHaveBeenCalledWith("landing_v2", "new");
      expect(track).toHaveBeenCalledWith("experiment_viewed", {
        experiment: "landing_v2",
        variant: "new",
        isForced,
      });
      expect(vi.mocked(setExperiment).mock.invocationCallOrder[0]).toBeLessThan(
        vi.mocked(track).mock.invocationCallOrder[0] ?? 0
      );
    }
  );

  it("records nothing for a page that is only prerendered", () => {
    // Arrange
    const documentStub = Object.assign(new EventTarget(), {
      cookie: "",
      prerendering: true,
    });
    vi.stubGlobal("document", documentStub);

    // Act
    reportLandingExposure("old");

    // Assert
    expect(track).not.toHaveBeenCalled();
  });
});
