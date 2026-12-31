import { afterEach, describe, expect, it, vi } from "vitest";

import {
  checkClientVersion,
  isVersionOlder,
} from "@/server/api/_kit/client-version";
import { parseClientVersion, readClientReleaseSettings } from "@/server/env";

const requestFrom = (platform?: string, version?: string): Request =>
  new Request("https://example.test/api/v1/me", {
    headers: {
      ...(platform && { "x-client-platform": platform }),
      ...(version && { "x-client-version": version }),
    },
  });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("isVersionOlder", () => {
  it.each([
    ["1.9", "1.10", true],
    ["1.10", "1.9", false],
    ["2", "2.0.0", false],
    ["2.0.0", "2.0.1", true],
  ])("%s older than %s: %s", (version, minimum, expected) => {
    expect(
      isVersionOlder(
        parseClientVersion(version) ?? [],
        parseClientVersion(minimum) ?? []
      )
    ).toBe(expected);
  });
});

describe("checkClientVersion", () => {
  it("refuses an older app with 426 in the v1 envelope", async () => {
    vi.stubEnv("APP_IOS_MIN_SUPPORTED_VERSION", "1.10.0");
    vi.stubEnv("APP_IOS_UPDATE_URL", "https://apps.example.test/gipiti");

    const response = checkClientVersion(requestFrom("ios", "1.9.3"));

    expect(response?.status).toBe(426);
    expect(await response?.json()).toMatchObject({
      defined: false,
      code: "UPGRADE_REQUIRED",
      status: 426,
      data: {
        reason: "client_too_old",
        minSupportedVersion: "1.10.0",
        updateUrl: "https://apps.example.test/gipiti",
      },
    });
  });

  it.each([
    ["the minimum itself", "ios", "1.10.0"],
    ["a newer version", "ios", "2.0"],
    ["no headers", undefined, undefined],
    ["only a platform", "ios", undefined],
    ["an unknown platform", "windows", "0.1"],
    ["a malformed version", "ios", "1.0-beta"],
    ["the other platform, unset", "android", "0.1"],
  ])("lets through %s", (_case, platform, version) => {
    vi.stubEnv("APP_IOS_MIN_SUPPORTED_VERSION", "1.10.0");

    expect(checkClientVersion(requestFrom(platform, version))).toBeNull();
  });

  it("blocks nothing with the variables unset", () => {
    expect(checkClientVersion(requestFrom("ios", "0.0.1"))).toBeNull();
    expect(checkClientVersion(requestFrom("android", "0.0.1"))).toBeNull();
  });
});

describe("readClientReleaseSettings", () => {
  it("counts a malformed value as unset and warns once, without it", () => {
    const warn = vi.spyOn(console, "warn").mockReturnValue(undefined);
    vi.stubEnv("APP_ANDROID_LATEST_VERSION", "latest");
    vi.stubEnv("APP_ANDROID_UPDATE_URL", "http://insecure.example.test");

    readClientReleaseSettings("android");
    const settings = readClientReleaseSettings("android");

    expect(settings).toEqual({
      minSupportedVersion: null,
      latestVersion: null,
      updateUrl: null,
    });
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls.flat().join(" ")).not.toContain("insecure");
  });
});
