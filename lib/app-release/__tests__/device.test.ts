import { describe, expect, it } from "vitest";

import {
  detectDevice,
  refineVariant,
  resolveVariant,
} from "@/lib/app-release/device";

const ANDROID =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36";
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";
const MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15";

describe("detectDevice", () => {
  it.each([
    [ANDROID, "android"],
    [IPHONE, "ios"],
    ["Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)", "ios"],
    [MAC, "desktop"],
    ["", "desktop"],
    [
      `${ANDROID} Telegram-Android/11.4.2 (Google Pixel 8; Android 14)`,
      "in_app",
    ],
    [`${ANDROID} VKAndroidApp/8.100-23000`, "in_app"],
    [`${IPHONE} com.vk.vkclient/8.0`, "ios"],
    [
      `${ANDROID} (compatible; Googlebot/2.1; +http://www.google.com/bot.html)`,
      "desktop",
    ],
    ["Mozilla/5.0 (compatible; YandexMobileBot/3.0; iPhone)", "desktop"],
    ["TelegramBot (like TwitterBot)", "desktop"],
    [
      "Mozilla/5.0 (Linux; Android 10; CUBOT NOTE 20) Chrome/120 Mobile",
      "android",
    ],
  ])("reads %s as %s", (userAgent, device) => {
    expect(detectDevice(userAgent)).toBe(device);
  });
});

describe("resolveVariant", () => {
  it.each([
    ["ios", true, true, "ios"],
    ["android", true, true, "unavailable"],
    ["android", true, false, "update"],
    ["desktop", false, false, "desktop"],
    ["in_app", false, false, "in_app"],
  ] as const)(
    "%s, from app %s, paused %s: %s",
    (device, isFromApp, isDownloadPaused, variant) => {
      expect(resolveVariant({ device, isFromApp, isDownloadPaused })).toBe(
        variant
      );
    }
  );
});

describe("refineVariant", () => {
  it("knows an iPad by its touch screen", () => {
    const browser = { userAgent: MAC, touchPoints: 5, isInsideTelegram: false };

    expect(refineVariant("desktop", browser)).toBe("ios");
    expect(refineVariant("desktop", { ...browser, touchPoints: 0 })).toBe(
      "desktop"
    );
  });

  it("knows Telegram's browser on Android", () => {
    const browser = {
      userAgent: ANDROID,
      touchPoints: 5,
      isInsideTelegram: true,
    };

    expect(refineVariant("android", browser)).toBe("in_app");
    expect(refineVariant("update", browser)).toBe("update");
  });
});
