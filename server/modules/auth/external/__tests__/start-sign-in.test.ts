import { beforeEach, describe, expect, it, vi } from "vitest";

import { startSignIn } from "@/server/modules/auth/external/start-sign-in";

const mocks = vi.hoisted(() => ({
  isAppSignInAvailable: vi.fn(),
  insertSignInAttempt: vi.fn(),
}));

vi.mock("@/server/modules/auth/external/configuration", () => ({
  isExternalSignInAvailable: () => Promise.resolve(true),
  isAppSignInAvailable: mocks.isAppSignInAvailable,
  getServiceCredentials: () => ({ clientId: "client" }),
  getSignInRedirectUri: () => "https://gipiti.ru/api/sign-in/vk/callback",
}));
vi.mock("@/server/modules/auth/external/queries/sign-in-attempts", () => ({
  insertSignInAttempt: mocks.insertSignInAttempt,
}));
vi.mock("@/server/modules/integrations/integration-config", () => ({
  getAppOrigin: () => "https://gipiti.ru",
}));

beforeEach(() => {
  vi.resetAllMocks();
});

describe("startSignIn of the app", () => {
  it.each([
    ["android", "https://gipiti.ru/app/sign-in"],
    ["ios", "gipiti://sign-in"],
  ] as const)(
    "asks the flag of %s and writes no attempt when it is off",
    async (platform, redirect) => {
      mocks.isAppSignInAvailable.mockResolvedValue(false);

      const result = await startSignIn({
        provider: "vk",
        returnTo: null,
        ip: null,
        app: { platform, redirect, challenge: "c".repeat(43) },
      });

      expect(result).toEqual({ status: "unavailable" });
      expect(mocks.isAppSignInAvailable).toHaveBeenCalledExactlyOnceWith(
        platform
      );
      expect(mocks.insertSignInAttempt).not.toHaveBeenCalled();
    }
  );
});
