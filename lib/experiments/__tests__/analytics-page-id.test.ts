import { describe, expect, it } from "vitest";

import { analyticsEventSchemas } from "@/core/analytics/events";
import {
  toAnalyticsPageId,
  toFaqQuestionId,
} from "@/lib/experiments/analytics-page-id";
import { SITE_PAGES } from "@/lib/experiments/site-pages";

describe("toAnalyticsPageId", () => {
  it.each(SITE_PAGES)("gives %s ids the event catalogue accepts", (page) => {
    for (const variant of ["old", "new"] as const) {
      const id = toAnalyticsPageId(page.replace("[slug]", "x"), variant);

      expect(
        analyticsEventSchemas.faq_opened.safeParse({
          page: id,
          question: toFaqQuestionId(0),
        }).success
      ).toBe(true);
    }
  });

  it.each([
    ["/", "new", "home_v2"],
    ["/models/kling-4-5", "old", "model"],
    ["/blog/preview", "old", null],
  ] as const)("names %s of the %s site %s", (path, variant, id) => {
    expect(toAnalyticsPageId(path, variant)).toBe(id);
  });
});
