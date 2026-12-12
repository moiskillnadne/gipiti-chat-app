import { describe, expect, it } from "vitest";
import { isSamePage } from "@/client/shared/analytics/page-identity";

describe("isSamePage", () => {
  it("treats /chat to /chat/<id> as the same page", () => {
    expect(isSamePage("/chat", "/chat/6f1c")).toBe(true);
  });

  it.each([
    ["/chat/a", "/chat/b"],
    ["/chat/a", "/chat"],
    ["/", "/chat/a"],
    ["/chat", "/chat/a/extra"],
    ["/chat", "/chat"],
    ["/models", "/chat"],
  ])("treats %s to %s as a navigation", (previousPath, path) => {
    expect(isSamePage(previousPath, path)).toBe(false);
  });
});
