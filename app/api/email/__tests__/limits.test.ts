import { beforeEach, describe, expect, it, vi } from "vitest";

import { isLinkActionLimited } from "@/app/api/email/_lib/limits";

const limit = vi.hoisted(() => vi.fn());
const verifyLinkToken = vi.hoisted(() => vi.fn());

vi.mock("@upstash/ratelimit", () => ({
  Ratelimit: class {
    static slidingWindow(): string {
      return "window";
    }
    limit = limit;
  },
}));
vi.mock("@/server/integrations/redis/client", () => ({
  getUpstashClient: () => ({}),
}));
vi.mock("@/server/modules/email-preferences/link-token", () => ({
  verifyLinkToken,
}));

describe("isLinkActionLimited", () => {
  beforeEach(() => {
    limit.mockReset();
    verifyLinkToken.mockReturnValue({ userId: "user-1" });
    vi.spyOn(console, "error").mockReturnValue();
  });

  it("counts by the token's account", async () => {
    limit.mockResolvedValue({ success: false });

    await expect(isLinkActionLimited("token")).resolves.toBe(true);
    expect(limit).toHaveBeenCalledWith("user-1");
  });

  it("does not count a token we did not make", async () => {
    verifyLinkToken.mockReturnValue(null);

    await expect(isLinkActionLimited("token")).resolves.toBe(false);
    expect(limit).not.toHaveBeenCalled();
  });

  it("lets the request through when the limiter fails", async () => {
    limit.mockRejectedValue(new Error("redis"));

    await expect(isLinkActionLimited("token")).resolves.toBe(false);
  });
});
