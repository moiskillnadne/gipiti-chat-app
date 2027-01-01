import type { AppRelease } from "./release-schema";

/**
 * The Android app's release that the site gives out, or null while there is
 * none: then `/app` and its downloads are 404. How to publish and take back:
 * `CLAUDE.md` beside this file.
 */
export const PUBLISHED_RELEASE: AppRelease | null = {
  version: "1.0.0",
  code: 1,
  channel: "site",
  date: "2027-01-01",
  notes: [],
  files: [
    {
      name: "gipiti-1.0.0-1-arm64-v8a.apk",
      abi: "arm64-v8a",
      bytes: 32_480_272,
      sha256:
        "d4b0ed3e2512ed4c85bd55a444b29dd3710d27e75168b64247b4e10581896444",
      minSdk: 24,
      path: "app-releases/android/1.0.0-1/gipiti-1.0.0-1-arm64-v8a.apk",
    },
    {
      name: "gipiti-1.0.0-1-armeabi-v7a.apk",
      abi: "armeabi-v7a",
      bytes: 31_218_766,
      sha256:
        "77257cf11529e7d7a6faf0c7127fd29f73945d5a39ad86a3f3a5a0d07ff9adcc",
      minSdk: 24,
      path: "app-releases/android/1.0.0-1/gipiti-1.0.0-1-armeabi-v7a.apk",
    },
  ],
};
