import { afterEach, describe, expect, it, vi } from "vitest";

import { endSession, MAX_SIGN_OUT_ATTEMPTS } from "@/lib/auth/end-session";

const signOutThatWorks = () => vi.fn<() => Promise<void>>().mockResolvedValue();

describe("endSession", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("signs out once when no session is left", async () => {
    const signOut = signOutThatWorks();

    const isSignedOut = await endSession({
      signOut,
      hasSession: () => Promise.resolve(false),
    });

    expect(isSignedOut).toBe(true);
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it("signs out again when the session was restored", async () => {
    const signOut = signOutThatWorks();
    const hasSession = vi
      .fn<() => Promise<boolean>>()
      .mockResolvedValueOnce(true)
      .mockResolvedValue(false);

    const isSignedOut = await endSession({ signOut, hasSession });

    expect(isSignedOut).toBe(true);
    expect(signOut).toHaveBeenCalledTimes(2);
  });

  it("gives up on a session that is restored every time", async () => {
    const signOut = signOutThatWorks();

    const isSignedOut = await endSession({
      signOut,
      hasSession: () => Promise.resolve(true),
    });

    expect(isSignedOut).toBe(false);
    expect(signOut).toHaveBeenCalledTimes(MAX_SIGN_OUT_ATTEMPTS);
  });

  it("rejects when the sign-out fails, without a check", async () => {
    const hasSession = vi.fn<() => Promise<boolean>>();

    const result = endSession({
      signOut: () => Promise.reject(new Error("offline")),
      hasSession,
    });

    await expect(result).rejects.toThrow("offline");
    expect(hasSession).not.toHaveBeenCalled();
  });

  it("counts a failed check after a sign-out as signed out", async () => {
    vi.spyOn(console, "error").mockReturnValue();
    const signOut = signOutThatWorks();

    const isSignedOut = await endSession({
      signOut,
      hasSession: () => Promise.reject(new Error("offline")),
    });

    expect(isSignedOut).toBe(true);
    expect(signOut).toHaveBeenCalledTimes(1);
  });
});
