import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type CallbackInput,
  finishCallback,
} from "@/server/modules/auth/external/finish-callback";
import { hashToken } from "@/server/modules/auth/reset-token";

const mocks = vi.hoisted(() => ({
  isExternalSignInAvailable: vi.fn(),
  isAppSignInAvailable: vi.fn(),
  spendState: vi.fn(),
  saveServiceProfile: vi.fn(),
  fetchProfile: vi.fn(),
  resolveReturn: vi.fn(),
  linkService: vi.fn(),
}));
vi.mock("@/server/modules/auth/external/link-service", () => ({
  linkService: mocks.linkService,
}));

vi.mock("@/server/modules/auth/external/configuration", () => ({
  isExternalSignInAvailable: mocks.isExternalSignInAvailable,
  isAppSignInAvailable: mocks.isAppSignInAvailable,
  getServiceCredentials: () => ({ clientId: "client" }),
  getSignInRedirectUri: () => "https://gipiti.ru/api/sign-in/vk/callback",
}));
vi.mock("@/server/modules/auth/external/queries/sign-in-attempts", () => ({
  spendState: mocks.spendState,
  saveServiceProfile: mocks.saveServiceProfile,
}));
vi.mock("@/server/modules/auth/external/services", () => ({
  EXTERNAL_SERVICES: { vk: { fetchProfile: mocks.fetchProfile } },
}));
vi.mock("@/server/modules/auth/external/resolve-return", () => ({
  resolveReturn: mocks.resolveReturn,
}));
vi.mock("@/server/modules/auth/external/secrets", async (importActual) => ({
  ...(await importActual<object>()),
  openVerifier: () => "verifier",
}));

const STATE = "s".repeat(43);
const BROWSER = "b".repeat(43);

const input: CallbackInput = {
  provider: "vk",
  state: STATE,
  code: "code",
  deviceId: "device",
  error: null,
  browserSecret: BROWSER,
  session: null,
  context: {
    ip: null,
    geo: { country: null, region: null, city: null, language: null },
    deviceId: null,
    anonymousId: null,
    referralCode: null,
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.isExternalSignInAvailable.mockResolvedValue(true);
  mocks.spendState.mockResolvedValue({
    id: "attempt-1",
    purpose: "sign_in",
    sealedVerifier: "sealed",
    returnTo: "/projects",
  });
  mocks.fetchProfile.mockResolvedValue({
    providerUserId: "7",
    email: "Ivan@Mail.ru",
  });
  mocks.resolveReturn.mockResolvedValue({
    status: "code_needed",
    page: "/login/confirm",
  });
});

describe("finishCallback", () => {
  it("spends the attempt by state, browser and service, and renews the cookie", async () => {
    const result = await finishCallback(input);

    expect(mocks.spendState).toHaveBeenCalledWith(
      expect.objectContaining({
        stateHash: hashToken(STATE),
        browserHash: hashToken(BROWSER),
        provider: "vk",
      })
    );
    const [{ newBrowserHash }] = mocks.spendState.mock.calls[0];
    expect(hashToken(result.browserSecret ?? "")).toBe(newBrowserHash);
    expect(result.returnTo).toBe("/projects");
    expect(mocks.saveServiceProfile).toHaveBeenCalledWith("attempt-1", {
      providerUserId: "7",
      providerEmail: "ivan@mail.ru",
    });
  });

  it.each([
    ["without the browser cookie", { browserSecret: undefined }],
    ["without a state", { state: null }],
  ])("refuses a return %s and touches nothing", async (_case, override) => {
    const result = await finishCallback({ ...input, ...override });

    expect(result).toMatchObject({ status: "failed", code: "expired" });
    expect(mocks.spendState).not.toHaveBeenCalled();
    expect(mocks.fetchProfile).not.toHaveBeenCalled();
  });

  it("refuses a foreign, repeated or expired state", async () => {
    mocks.spendState.mockResolvedValue(null);

    const result = await finishCallback(input);

    expect(result).toMatchObject({ status: "failed", code: "expired" });
    expect(mocks.fetchProfile).not.toHaveBeenCalled();
  });

  it.each([
    ["without the browser cookie", { browserSecret: undefined }],
    ["with a state nothing knows", {}],
  ])("tells a signed-in person on the account, %s", async (_case, override) => {
    mocks.spendState.mockResolvedValue(null);

    const result = await finishCallback({
      ...input,
      ...override,
      session: { userId: "user-1", tokenVersion: 2 },
    });

    expect(result).toMatchObject({ status: "link_failed", code: "expired" });
  });

  it.each([
    ["access_denied", "cancelled"],
    ["server_error", "unavailable"],
  ])("spends the attempt on error=%s and answers %s", async (error, code) => {
    const result = await finishCallback({ ...input, code: null, error });

    expect(mocks.spendState).toHaveBeenCalledOnce();
    expect(result).toMatchObject({ status: "failed", code });
  });

  it("answers unavailable when the service fails, without saving anything", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {
      // Asserted on elsewhere.
    });
    mocks.fetchProfile.mockRejectedValue(new Error("down"));

    const result = await finishCallback(input);

    expect(result).toMatchObject({ status: "failed", code: "unavailable" });
    expect(mocks.saveServiceProfile).not.toHaveBeenCalled();
  });

  it("does nothing while the service is switched off", async () => {
    mocks.isExternalSignInAvailable.mockResolvedValue(false);

    const result = await finishCallback(input);

    expect(result).toMatchObject({ status: "failed", code: "unavailable" });
    expect(mocks.spendState).not.toHaveBeenCalled();
  });
});

describe("finishCallback for a link from the account", () => {
  const session = { userId: "user-1", tokenVersion: 2 };

  beforeEach(() => {
    mocks.spendState.mockResolvedValue({
      id: "attempt-1",
      purpose: "link",
      userId: "user-1",
      accountTokenVersion: 2,
      sealedVerifier: "sealed",
    });
    mocks.linkService.mockResolvedValue({ status: "linked" });
  });

  it("links for the session that started it", async () => {
    const result = await finishCallback({ ...input, session });

    expect(result).toMatchObject({ status: "linked", browserSecret: null });
    expect(mocks.linkService).toHaveBeenCalledWith(
      expect.objectContaining({ email: "ivan@mail.ru" })
    );
    expect(mocks.resolveReturn).not.toHaveBeenCalled();
  });

  it.each([
    ["nobody", null],
    ["another account", { userId: "user-2", tokenVersion: 2 }],
    ["an older session", { userId: "user-1", tokenVersion: 1 }],
  ])("reads no profile for %s", async (_case, other) => {
    const result = await finishCallback({ ...input, session: other });

    expect(result).toMatchObject({
      status: "link_failed",
      code: "unavailable",
    });
    expect(mocks.fetchProfile).not.toHaveBeenCalled();
  });

  it("says it was cancelled on the account page", async () => {
    const result = await finishCallback({
      ...input,
      session,
      code: null,
      error: "access_denied",
    });

    expect(result).toMatchObject({ status: "link_failed", code: "cancelled" });
  });
});

describe("finishCallback, where a refused visitor was going", () => {
  it.each([
    ["a cancel", { error: "access_denied" }],
    ["a failure of the service", { error: "server_error" }],
    ["no code", { code: null }],
  ])("is kept after %s", async (_case, overrides) => {
    const result = await finishCallback({ ...input, ...overrides });

    expect(result).toMatchObject({ status: "failed", returnTo: "/projects" });
  });

  it("is kept when the profile cannot be read", async () => {
    mocks.fetchProfile.mockRejectedValue(new Error("down"));

    const result = await finishCallback(input);

    expect(result).toMatchObject({ status: "failed", returnTo: "/projects" });
  });

  it("is not told to a browser the attempt does not belong to", async () => {
    mocks.spendState.mockResolvedValue(null);

    const result = await finishCallback(input);

    expect(result).toMatchObject({ status: "failed", returnTo: null });
  });
});

describe("finishCallback of the app's attempt", () => {
  it.each([
    ["android", "https://gipiti.ru/app/sign-in"],
    ["ios", "gipiti://sign-in"],
  ])(
    "asks the flag of the %s attempt and ends in the app when it is off",
    async (platform, appRedirect) => {
      mocks.spendState.mockResolvedValue({
        id: "attempt-1",
        purpose: "sign_in",
        appRedirect,
        appChallenge: "c".repeat(43),
        returnTo: `app:${platform}`,
      });
      mocks.isAppSignInAvailable.mockResolvedValue(false);

      const result = await finishCallback(input);

      expect(mocks.isAppSignInAvailable).toHaveBeenCalledExactlyOnceWith(
        platform
      );
      expect(result).toMatchObject({ code: "unavailable", appRedirect });
      expect(mocks.fetchProfile).not.toHaveBeenCalled();
    }
  );
});
