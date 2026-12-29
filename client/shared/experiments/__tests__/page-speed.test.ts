import { beforeEach, describe, expect, it, vi } from "vitest";
import { trackOnPath } from "@/client/shared/analytics/analytics";
import { createSpeedReport } from "@/client/shared/experiments/page-speed";
import { analyticsEventSchemas } from "@/core/analytics/events";

vi.mock("@/client/shared/analytics/analytics", () => ({
  trackOnPath: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

describe("createSpeedReport", () => {
  it("sends the latest values once, in the catalogue's shape", () => {
    // Arrange
    const report = createSpeedReport(() => "/");
    report.record({ name: "LCP", value: 900.4 });
    report.record({ name: "LCP", value: 1400.6 });
    report.record({ name: "CLS", value: 0.012_345 });

    // Act
    report.send();
    report.send();

    // Assert
    const props = { lcpMs: 1401, cls: 0.0123 };
    expect(trackOnPath).toHaveBeenCalledOnce();
    expect(trackOnPath).toHaveBeenCalledWith("/", "page_speed_measured", props);
    expect(
      analyticsEventSchemas.page_speed_measured.safeParse(props).success
    ).toBe(true);
  });

  it("sends nothing before the largest paint is known", () => {
    // Arrange
    const report = createSpeedReport(() => "/");
    report.record({ name: "CLS", value: 0 });

    // Act
    report.send();

    // Assert
    expect(trackOnPath).not.toHaveBeenCalled();
  });

  it("measures again after a restore from the back/forward cache", () => {
    // Arrange
    const report = createSpeedReport(() => "/");
    report.record({ name: "LCP", value: 100 });
    report.send();

    // Act
    report.reset();
    report.record({ name: "LCP", value: 40 });
    report.send();

    // Assert
    expect(trackOnPath).toHaveBeenCalledTimes(2);
  });
});
