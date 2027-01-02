import type { AppRelease } from "./release-schema";

/**
 * The Android app's release that the site gives out, or null while there is
 * none: then `/app` and its downloads are 404. How to publish and take back:
 * `CLAUDE.md` beside this file.
 */
export const PUBLISHED_RELEASE: AppRelease | null = {
  version: "1.0.1",
  code: 2,
  channel: "site",
  date: "2027-01-02",
  notes: [],
  files: [
    {
      name: "gipiti-1.0.1-2-arm64-v8a.apk",
      abi: "arm64-v8a",
      bytes: 34_438_869,
      sha256:
        "0cade30338109aeb25b25fbf6a84623dbe4e2669a82adf9d007006e62dc9c0a4",
      minSdk: 24,
      path: "app-releases/android/1.0.1-2/gipiti-1.0.1-2-arm64-v8a.apk",
    },
    {
      name: "gipiti-1.0.1-2-armeabi-v7a.apk",
      abi: "armeabi-v7a",
      bytes: 33_132_313,
      sha256:
        "c1f6c3779864ec5b93b16bdf0a3ee5d8bb80655c9aa05b229a51cdcd8bd7e2a2",
      minSdk: 24,
      path: "app-releases/android/1.0.1-2/gipiti-1.0.1-2-armeabi-v7a.apk",
    },
  ],
};
