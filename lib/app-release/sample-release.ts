import type { AppRelease } from "./release-schema";

const SAMPLE_FOLDER = "app-releases/android/1.0.0-1";

/** A release that does not exist, for a local check and the browser tests. */
export const SAMPLE_RELEASE: AppRelease = {
  version: "1.0.0",
  code: 1,
  channel: "sample",
  date: "2027-01-12",
  notes: [
    "Фото можно обрезать перед отправкой",
    "Диктовка не прерывается, если погас экран",
    "Исправили вылет при открытии больших PDF",
  ],
  files: [
    {
      name: "gipiti-1.0.0.apk",
      abi: "arm64-v8a",
      bytes: 58_000_000,
      sha256:
        "d82d456af9aa6e87bcdf7d6f01ec64d6d802927d6886730022ed71c02b4fcc9b",
      minSdk: 24,
      path: `${SAMPLE_FOLDER}/gipiti-1.0.0.apk`,
    },
    {
      name: "gipiti-1.0.0-armv7.apk",
      abi: "armeabi-v7a",
      bytes: 52_000_000,
      sha256:
        "c8b145bd203f469c2a65f366ddd902dce6cf9650f52dffad432e7faf5bbabeb4",
      minSdk: 24,
      path: `${SAMPLE_FOLDER}/gipiti-1.0.0-armv7.apk`,
    },
  ],
};
