import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { undoToast } from "@/components/memory/hooks/memory-stores";
import { signOutToLogin } from "@/components/sign-out-to-login";

const mocks = vi.hoisted(() => ({ signOut: vi.fn(), assign: vi.fn() }));

vi.mock("next-auth/react", () => ({ signOut: mocks.signOut }));
vi.mock("@/components/toast", () => ({ toast: vi.fn() }));

describe("signOutToLogin", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal("window", { location: { assign: mocks.assign } });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 200 }))
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("waits for a pending forget before it ends the session", async () => {
    // Arrange: a forget whose request is not answered yet.
    let answer: () => void = () => {
      // Replaced by the promise below at once.
    };
    const sent = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const commit = vi.fn(() => sent);
    undoToast.show({ message: "forgotten", undo: vi.fn(), commit });

    // Act
    const signingOut = signOutToLogin();
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Assert
    expect(commit).toHaveBeenCalledOnce();
    expect(mocks.signOut).not.toHaveBeenCalled();

    answer();
    await expect(signingOut).resolves.toBe(true);
    expect(mocks.signOut).toHaveBeenCalledOnce();
    expect(mocks.assign).toHaveBeenCalledWith("/login");
  });
});
