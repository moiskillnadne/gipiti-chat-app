import { describe, expect, it } from "vitest";

import { maskEventUrl } from "@/components/analytics/vercel-analytics";

describe("maskEventUrl", () => {
  it("takes the invite code out of the address and keeps the event", () => {
    expect(
      maskEventUrl({
        type: "pageview",
        url: "https://gipiti.ru/i/0123456789",
      })
    ).toEqual({ type: "pageview", url: "https://gipiti.ru/i" });
  });
});
