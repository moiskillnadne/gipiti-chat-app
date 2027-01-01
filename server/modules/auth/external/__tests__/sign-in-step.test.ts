import { beforeEach, describe, expect, it, vi } from "vitest";

import { loadSignInStep } from "@/server/modules/auth/external/sign-in-step";

const mocks = vi.hoisted(() => ({
  findOpenSignInByBrowser: vi.fn(),
  getUserByEmail: vi.fn(),
  isExternalSignInAvailable: vi.fn(),
  isAppSignInAvailable: vi.fn(),
}));

vi.mock("@/server/modules/auth/external/queries/sign-in-attempts", () => ({
  findOpenSignInByBrowser: mocks.findOpenSignInByBrowser,
}));
vi.mock("@/server/modules/users/queries/get-by-email", () => ({
  getUserByEmail: mocks.getUserByEmail,
}));
vi.mock("@/server/modules/auth/external/configuration", () => ({
  isExternalSignInAvailable: mocks.isExternalSignInAvailable,
  isAppSignInAvailable: mocks.isAppSignInAvailable,
}));
vi.mock("@/server/modules/auth/external/sign-in-code", () => ({
  secondsUntilNextCode: () => 0,
}));

const BROWSER = "b".repeat(43);

const attemptWith = (fields: object) => {
  mocks.findOpenSignInByBrowser.mockResolvedValue({
    provider: "vk",
    providerEmail: null,
    email: null,
    codeHash: "hash",
    codeExpiresAt: new Date(Date.now() + 60_000),
    codeAttempts: 0,
    codesSent: 1,
    codeVerifiedAt: null,
    ...fields,
  });
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.isExternalSignInAvailable.mockResolvedValue(true);
  mocks.getUserByEmail.mockResolvedValue({ emailVerified: false });
});

describe("loadSignInStep", () => {
  it("masks an address the service named and warns about the wipe", async () => {
    attemptWith({ providerEmail: "ivan@mail.ru" });

    expect(await loadSignInStep(BROWSER)).toMatchObject({
      status: "code",
      email: "i••••••n@mail.ru",
      needsWipeWarning: true,
      hasLiveCode: true,
    });
  });

  it("says nothing about an account for a typed address before the code", async () => {
    attemptWith({ email: "ivan@mail.ru" });

    expect(await loadSignInStep(BROWSER)).toMatchObject({
      email: "ivan@mail.ru",
      needsWipeWarning: false,
    });
    expect(mocks.getUserByEmail).not.toHaveBeenCalled();
  });

  it("warns on the separate confirmation after a right code", async () => {
    attemptWith({ email: "ivan@mail.ru", codeVerifiedAt: new Date() });

    expect(await loadSignInStep(BROWSER)).toEqual({
      status: "confirm",
      provider: "vk",
      needsWipeWarning: true,
    });
  });

  it.each([
    ["a live code", {}, null],
    ["a letter that did not leave", { codeHash: null }, "not_sent"],
    ["an old code", { codeExpiresAt: new Date(Date.now() - 1) }, "expired"],
    ["five wrong checks", { codeAttempts: 5 }, "too_many_attempts"],
  ])("names what is wrong with %s", async (_case, fields, codeProblem) => {
    attemptWith({ email: "ivan@mail.ru", ...fields });

    expect(await loadSignInStep(BROWSER)).toMatchObject({
      codeProblem,
      hasLiveCode: codeProblem === null,
    });
    expect(mocks.getUserByEmail).not.toHaveBeenCalled();
  });

  it("has nothing to show without a cookie or with the flag off", async () => {
    attemptWith({});
    expect(await loadSignInStep(undefined)).toEqual({ status: "none" });

    mocks.isExternalSignInAvailable.mockResolvedValue(false);
    expect(await loadSignInStep(BROWSER)).toEqual({ status: "none" });
  });
});

describe("loadSignInStep of the app's attempt", () => {
  const appChallenge = "c".repeat(43);

  it.each([
    ["android", "https://gipiti.ru/app/sign-in"],
    ["ios", "gipiti://sign-in"],
  ])("asks the flag of the %s attempt", async (platform, appRedirect) => {
    attemptWith({ appRedirect, appChallenge, returnTo: `app:${platform}` });
    mocks.isAppSignInAvailable.mockResolvedValue(false);

    expect(await loadSignInStep(BROWSER)).toEqual({ status: "none" });
    expect(mocks.isAppSignInAvailable).toHaveBeenCalledExactlyOnceWith(
      platform
    );
  });

  it("asks with no platform for a pair that is no longer allowed", async () => {
    attemptWith({
      appRedirect: "gipiti://sign-in",
      appChallenge,
      returnTo: "app:android",
    });
    mocks.isAppSignInAvailable.mockResolvedValue(false);

    expect(await loadSignInStep(BROWSER)).toEqual({ status: "none" });
    expect(mocks.isAppSignInAvailable).toHaveBeenCalledExactlyOnceWith(null);
  });
});
