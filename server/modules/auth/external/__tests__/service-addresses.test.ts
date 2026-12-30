import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const DOUBLE = "http://127.0.0.1:4010";

const load = async () => {
  vi.resetModules();

  return await import("@/server/modules/auth/external/service-addresses");
};

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("VERCEL", undefined);
  vi.stubEnv("VERCEL_ENV", undefined);
  vi.stubEnv("SIGN_IN_SERVICE_DOUBLE_ORIGIN", DOUBLE);
  vi.spyOn(console, "error").mockImplementation(() => {
    // The ignored double is asserted on, not printed.
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("getServiceAddresses", () => {
  it.each([DOUBLE, "http://localhost:4010"])(
    "uses the double at %s",
    async (origin) => {
      vi.stubEnv("SIGN_IN_SERVICE_DOUBLE_ORIGIN", origin);
      const { getServiceAddresses } = await load();

      expect(getServiceAddresses("yandex")).toEqual({
        authorize: `${origin}/yandex/authorize`,
        token: `${origin}/yandex/token`,
        profile: `${origin}/yandex/info?format=json`,
      });
      expect(getServiceAddresses("vk").token).toBe(`${origin}/vk/oauth2/auth`);
    }
  );

  it("takes an empty VERCEL and VERCEL_ENV as unset", async () => {
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("VERCEL_ENV", "");
    const { getServiceAddresses } = await load();

    expect(getServiceAddresses("yandex").token).toBe(`${DOUBLE}/yandex/token`);
  });

  it.each([
    ["in production", "NODE_ENV", "production"],
    ["with VERCEL set", "VERCEL", "1"],
    ["with VERCEL_ENV set", "VERCEL_ENV", "preview"],
    ["for another host", "SIGN_IN_SERVICE_DOUBLE_ORIGIN", "http://evil.test"],
    [
      "for a lookalike host",
      "SIGN_IN_SERVICE_DOUBLE_ORIGIN",
      "http://localhost.evil.test",
    ],
    [
      "for a userinfo trick",
      "SIGN_IN_SERVICE_DOUBLE_ORIGIN",
      "http://localhost@evil.test",
    ],
    [
      "for a value that is no address",
      "SIGN_IN_SERVICE_DOUBLE_ORIGIN",
      "localhost",
    ],
  ])("ignores the double %s and says so once", async (_case, name, value) => {
    vi.stubEnv(name, value);
    const { getServiceAddresses } = await load();

    expect(getServiceAddresses("yandex").authorize).toBe(
      "https://oauth.yandex.ru/authorize"
    );
    expect(getServiceAddresses("vk").authorize).toBe(
      "https://id.vk.ru/authorize"
    );
    expect(console.error).toHaveBeenCalledTimes(1);
  });
});
