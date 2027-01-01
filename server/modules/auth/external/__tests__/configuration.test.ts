import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const flags = vi.hoisted(() => ({
  isAppExternalSignInEnabled: vi.fn(),
  isIosAppExternalSignInEnabled: vi.fn(),
  isYandexSignInEnabled: vi.fn(),
  isVkSignInEnabled: vi.fn(),
}));

vi.mock("@/server/flags", () => flags);

const load = async () => {
  vi.resetModules();

  return await import("@/server/modules/auth/external/configuration");
};

beforeEach(() => {
  flags.isYandexSignInEnabled.mockResolvedValue(true);
  flags.isVkSignInEnabled.mockResolvedValue(true);
  vi.stubEnv("YANDEX_ID_CLIENT_ID", "yandex-client");
  vi.stubEnv("YANDEX_ID_CLIENT_SECRET", "yandex-secret");
  vi.stubEnv("VK_ID_CLIENT_ID", "vk-client");
  vi.stubEnv(
    "INTEGRATIONS_ENCRYPTION_KEY",
    Buffer.alloc(32, 1).toString("base64")
  );
  vi.spyOn(console, "error").mockImplementation(() => {
    // Asserted on, not printed.
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("getAvailableExternalProviders", () => {
  it("offers both services when flags and keys are there", async () => {
    const { getAvailableExternalProviders } = await load();

    expect(await getAvailableExternalProviders()).toEqual(["yandex", "vk"]);
  });

  it("leaves out a service whose flag is off or cannot be read", async () => {
    flags.isYandexSignInEnabled.mockResolvedValue(false);
    flags.isVkSignInEnabled.mockRejectedValue(new Error("flags are down"));
    const { getAvailableExternalProviders } = await load();

    expect(await getAvailableExternalProviders()).toEqual([]);
  });

  it.each(["YANDEX_ID_CLIENT_ID", "YANDEX_ID_CLIENT_SECRET"])(
    "names a missing %s once and never a value",
    async (variable) => {
      vi.stubEnv(variable, "");
      const { isExternalSignInAvailable } = await load();

      expect(await isExternalSignInAvailable("yandex")).toBe(false);
      expect(await isExternalSignInAvailable("yandex")).toBe(false);
      expect(console.error).toHaveBeenCalledExactlyOnceWith(
        `[external-sign-in] ${variable} is not set`
      );
    }
  );

  it("offers nothing when the verifier cannot be sealed", async () => {
    vi.stubEnv("INTEGRATIONS_ENCRYPTION_KEY", "");
    const { getAvailableExternalProviders } = await load();

    expect(await getAvailableExternalProviders()).toEqual([]);
  });
});

describe("isAppSignInAvailable", () => {
  it.each([
    { isAndroidOn: false, isIosOn: false },
    { isAndroidOn: true, isIosOn: false },
    { isAndroidOn: false, isIosOn: true },
    { isAndroidOn: true, isIosOn: true },
  ])(
    "asks each platform its own flag: android $isAndroidOn, ios $isIosOn",
    async ({ isAndroidOn, isIosOn }) => {
      flags.isAppExternalSignInEnabled.mockResolvedValue(isAndroidOn);
      flags.isIosAppExternalSignInEnabled.mockResolvedValue(isIosOn);
      const { isAppSignInAvailable } = await load();

      expect(await isAppSignInAvailable("android")).toBe(isAndroidOn);
      expect(await isAppSignInAvailable("ios")).toBe(isIosOn);
      expect(await isAppSignInAvailable(null)).toBe(false);
    }
  );

  it.each([
    ["android", "isAppExternalSignInEnabled"],
    ["ios", "isIosAppExternalSignInEnabled"],
  ] as const)(
    "is off for %s when its flag cannot be read",
    async (platform, key) => {
      flags[key].mockRejectedValue(new Error("flags are down"));
      const { isAppSignInAvailable } = await load();

      expect(await isAppSignInAvailable(platform)).toBe(false);
    }
  );
});
