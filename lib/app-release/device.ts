/** What the visitor holds, as far as the user agent tells. */
export type AppDevice = "desktop" | "android" | "ios" | "in_app";

export type AppPageVariant = AppDevice | "update" | "unavailable";

// A crawler may name a phone; it gets the page with everything on it.
const CRAWLER_PATTERN =
  /[a-z.]*bot[/;)]|crawler|spider|slurp|facebookexternalhit|vkshare/i;
const IOS_PATTERN = /iPhone|iPad|iPod/;
// The browsers inside Telegram and VK, which may not download a file.
const IN_APP_PATTERN =
  /Telegram-Android|VKAndroidApp|com\.vk\.vkclient|vk_client/i;
const ANDROID_PATTERN = /Android/;

export const detectDevice = (userAgent: string): AppDevice => {
  if (CRAWLER_PATTERN.test(userAgent)) {
    return "desktop";
  }
  if (IOS_PATTERN.test(userAgent)) {
    return "ios";
  }
  if (IN_APP_PATTERN.test(userAgent)) {
    return "in_app";
  }

  return ANDROID_PATTERN.test(userAgent) ? "android" : "desktop";
};

export const resolveVariant = ({
  device,
  isFromApp,
  isDownloadPaused,
}: {
  device: AppDevice;
  isFromApp: boolean;
  isDownloadPaused: boolean;
}): AppPageVariant => {
  if (device === "ios") {
    return "ios";
  }
  if (isDownloadPaused) {
    return "unavailable";
  }

  return isFromApp ? "update" : device;
};

/** An iPad names itself a Mac, and has a touch screen. */
export const mayBeIpad = (userAgent: string): boolean =>
  userAgent.includes("Macintosh");

/** What only the browser knows and the server could not. */
export const refineVariant = (
  variant: AppPageVariant,
  browser: { userAgent: string; touchPoints: number; isInsideTelegram: boolean }
): AppPageVariant => {
  if (mayBeIpad(browser.userAgent) && browser.touchPoints > 1) {
    return "ios";
  }

  return variant === "android" && browser.isInsideTelegram ? "in_app" : variant;
};
