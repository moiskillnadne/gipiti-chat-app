import { beforeEach, describe, expect, it, vi } from "vitest";

import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";
import { checkAnalyticsVolume } from "@/server/modules/analytics/check-analytics-volume";
import { countAnalyticsEventsSince } from "@/server/modules/analytics/queries/count-analytics-events";

vi.mock("@/server/modules/alerts/send-ops-alert", () => ({
  scheduleOpsAlert: vi.fn(),
}));
vi.mock("@/server/modules/analytics/queries/count-analytics-events", () => ({
  countAnalyticsEventsSince: vi.fn(),
}));

const NOW = new Date("2026-12-29T12:00:00.000Z");

beforeEach(() => {
  vi.clearAllMocks();
});

describe("checkAnalyticsVolume", () => {
  it("counts the last 24 hours and stays silent at the threshold", async () => {
    // Arrange
    vi.mocked(countAnalyticsEventsSince).mockResolvedValue(200_000);

    // Act
    const total = await checkAnalyticsVolume(NOW);

    // Assert
    expect(total).toBe(200_000);
    expect(countAnalyticsEventsSince).toHaveBeenCalledWith(
      new Date("2026-12-28T12:00:00.000Z")
    );
    expect(scheduleOpsAlert).not.toHaveBeenCalled();
  });

  it("raises an ops alert above the threshold", async () => {
    // Arrange
    vi.mocked(countAnalyticsEventsSince).mockResolvedValue(200_001);

    // Act
    await checkAnalyticsVolume(NOW);

    // Assert
    expect(scheduleOpsAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        key: "analytics-volume",
        dedupeId: "2026-12-29",
      })
    );
  });
});
