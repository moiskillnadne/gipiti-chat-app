import { afterEach, describe, expect, it, vi } from "vitest";

import {
  APP_UPDATE_URL,
  withAppRelease,
} from "@/lib/app-release/client-settings";
import { getAppRelease } from "@/lib/app-release/get-app-release";
import { PUBLISHED_RELEASE } from "@/lib/app-release/published-release";
import {
  formatReleaseDate,
  toAndroidVersion,
  toMegabytes,
} from "@/lib/app-release/release-facts";
import { appReleaseSchema } from "@/lib/app-release/release-schema";
import { SAMPLE_RELEASE } from "@/lib/app-release/sample-release";

const settings = {
  minSupportedVersion: "0.5",
  latestVersion: "0.9",
  updateUrl: "https://x.test",
};
const [mainFile, oldFile] = SAMPLE_RELEASE.files;

afterEach(() => vi.unstubAllEnvs());

describe("the committed release", () => {
  it("fits the schema when there is one", () => {
    if (PUBLISHED_RELEASE) {
      expect(appReleaseSchema.parse(PUBLISHED_RELEASE)).toEqual(
        PUBLISHED_RELEASE
      );
    }
  });

  it("has a sample that fits the schema", () => {
    expect(appReleaseSchema.safeParse(SAMPLE_RELEASE).success).toBe(true);
  });

  it.each([
    ["without the main file", [oldFile]],
    ["with two files for one processor", [mainFile, mainFile]],
    [
      "with a name that lacks the version",
      [{ ...mainFile, name: "gipiti.apk" }],
    ],
    [
      "with a path outside the releases",
      [{ ...mainFile, path: "u/1/gipiti-1.0.0.apk" }],
    ],
    ["with a checksum that is not one", [{ ...mainFile, sha256: "abc" }]],
  ])("is refused %s", (_name, files) => {
    expect(
      appReleaseSchema.safeParse({ ...SAMPLE_RELEASE, files }).success
    ).toBe(false);
  });
});

describe("getAppRelease", () => {
  it.each(["1", "paused"])(
    "gives the sample for %s outside production",
    (mode) => {
      vi.stubEnv("APP_RELEASE_SAMPLE", mode);
      vi.stubEnv("VERCEL", "");
      vi.stubEnv("VERCEL_ENV", "");

      expect(getAppRelease()).toMatchObject({
        version: "1.0.0",
        isDownloadPaused: mode === "paused",
      });
    }
  );

  it.each([
    ["NODE_ENV", "production"],
    ["VERCEL", "1"],
    ["VERCEL_ENV", "preview"],
  ])("ignores the sample when %s is %s", (name, value) => {
    vi.stubEnv("APP_RELEASE_SAMPLE", "1");
    vi.stubEnv(name, value);

    expect(getAppRelease()).toBe(PUBLISHED_RELEASE);
  });
});

describe("withAppRelease", () => {
  it("takes the version and the page from the release", () => {
    expect(withAppRelease(settings, SAMPLE_RELEASE)).toEqual({
      minSupportedVersion: "0.5",
      latestVersion: "1.0.0",
      updateUrl: APP_UPDATE_URL,
    });
  });

  it.each([
    ["no release", null],
    ["a paused one", { ...SAMPLE_RELEASE, isDownloadPaused: true }],
  ])("keeps the variables with %s", (_name, release) => {
    expect(withAppRelease(settings, release)).toEqual(settings);
  });
});

describe("the facts of a release", () => {
  it("computes the size and the Android version", () => {
    expect(toMegabytes(57_600_000)).toBe(58);
    expect(toAndroidVersion(24)).toBe("7.0");
    expect(toAndroidVersion(29)).toBe("10");
  });

  it("names the year only when it is not the current one", () => {
    const now = new Date("2027-05-01T00:00:00Z");

    expect(formatReleaseDate("2027-01-12", now)).toBe("12 января");
    expect(formatReleaseDate("2026-12-30", now)).toBe("30 декабря 2026");
  });
});
