import { ORPCError } from "@orpc/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  redirect: vi.fn((path: string): never => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  }),
}));

vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));

import { withLoginRedirect } from "@/server/http/with-login-redirect";

describe("withLoginRedirect", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns what the load returns", async () => {
    // Act
    const result = await withLoginRedirect(() => Promise.resolve("data"));

    // Assert
    expect(result).toBe("data");
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("sends the visitor to the login page on a 401 from the API", async () => {
    // Arrange
    const load = () =>
      Promise.reject(new ORPCError("UNAUTHORIZED", { status: 401 }));

    // Act
    const outcome = withLoginRedirect(load);

    // Assert
    await expect(outcome).rejects.toThrow("NEXT_REDIRECT:/login");
    expect(mocks.redirect).toHaveBeenCalledWith("/login");
  });

  it("rethrows any other error unchanged", async () => {
    // Arrange
    const failure = new ORPCError("INTERNAL_SERVER_ERROR", { status: 500 });

    // Act
    const outcome = withLoginRedirect(() => Promise.reject(failure));

    // Assert
    await expect(outcome).rejects.toBe(failure);
    expect(mocks.redirect).not.toHaveBeenCalled();
  });
});
