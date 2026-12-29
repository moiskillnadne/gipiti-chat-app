import { describe, expect, it, vi } from "vitest";

import { createAnalytics } from "@/client/shared/analytics/create-analytics";
import { maskInviteCode } from "@/client/shared/analytics/mask-invite-code";
import type { PageView } from "@/client/shared/analytics/types";

describe("maskInviteCode", () => {
  it.each([
    ["/i/0123456789", "/i"],
    ["https://gipiti.ru/i/0123456789?utm_source=x", "https://gipiti.ru/i"],
    ["/account/invite", "/account/invite"],
    ["https://example.com/i/about", "https://example.com/i/about"],
    ["", ""],
  ])("reports %s as %s", (input, expected) => {
    expect(maskInviteCode(input)).toBe(expected);
  });

  it("keeps the code out of page views and referrers", () => {
    // Arrange
    const page = vi.fn<(view: PageView) => void>();
    const analytics = createAnalytics({
      sinks: [{ name: "spy", track: vi.fn(), page }],
      readEnvironment: () => ({
        path: null,
        buildId: null,
        viewport: null,
        utm: null,
        sessionId: null,
        entryPath: null,
        referrerHost: null,
      }),
      createId: () => "id",
      now: () => 0,
      reportSinkFailure: vi.fn(),
    });

    // Act
    analytics.trackPageView("/i/0123456789");
    analytics.trackPageView("/register");

    // Assert
    expect(page.mock.calls.map(([view]) => view.path)).toEqual([
      "/i",
      "/register",
    ]);
    expect(page.mock.calls[1]?.[0].referrerPath).toBe("/i");
  });
});
