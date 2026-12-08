import type {
  ImageGenSetting,
  ThinkingSetting,
  VideoGenSetting,
} from "@/lib/ai/models";
import {
  IMAGE_ASPECT_COOKIE_PREFIX,
  IMAGE_QUALITY_COOKIE_PREFIX,
  IMAGE_STYLE_COOKIE_PREFIX,
  serializeThinkingSetting,
  THINKING_COOKIE_PREFIX,
  VIDEO_ASPECT_COOKIE_PREFIX,
  VIDEO_DURATION_COOKIE_PREFIX,
  VIDEO_MODE_COOKIE_PREFIX,
  VIDEO_RESOLUTION_COOKIE_PREFIX,
} from "@/lib/ai/models";
import { CHAT_MODEL_COOKIE } from "@/lib/chat/initial-model-settings";

/**
 * A session cookie for the whole site, the same shape the server actions set.
 * The value is encoded because Next decodes cookie values when it reads them.
 */
export const serializeModelCookie = (name: string, value: string): string =>
  `${name}=${encodeURIComponent(value)}; path=/; samesite=lax`;

/** One cookie of this page by name, decoded; undefined on the server or when unset. */
export const readBrowserCookie = (name: string): string | undefined => {
  if (typeof document === "undefined") {
    return;
  }
  const prefix = `${name}=`;
  const entry = document.cookie
    .split("; ")
    .find((cookie) => cookie.startsWith(prefix));
  if (entry === undefined) {
    return;
  }
  try {
    return decodeURIComponent(entry.slice(prefix.length));
  } catch {
    // A cookie that is not valid percent-encoding: treat it as unset.
    return;
  }
};

const writeCookie = (name: string, value: string): void => {
  if (typeof document === "undefined") {
    return;
  }
  // The write must be synchronous (set before the next navigation); the Cookie Store API is async.
  // biome-ignore lint/suspicious/noDocumentCookie: synchronous write is required
  document.cookie = serializeModelCookie(name, value);
};

/** Writes the cookie of one setting field; an undefined field is left as it was. */
const writeCookieIfDefined = (
  prefix: string,
  modelId: string,
  value: string | undefined
): void => {
  if (value) {
    writeCookie(`${prefix}-${modelId}`, value);
  }
};

export const writeChatModelCookie = (modelId: string): void => {
  writeCookie(CHAT_MODEL_COOKIE, modelId);
};

export const writeThinkingSettingCookie = (
  modelId: string,
  setting: ThinkingSetting
): void => {
  writeCookie(
    `${THINKING_COOKIE_PREFIX}-${modelId}`,
    serializeThinkingSetting(setting)
  );
};

export const writeImageGenSettingCookies = (
  modelId: string,
  setting: ImageGenSetting
): void => {
  writeCookieIfDefined(IMAGE_QUALITY_COOKIE_PREFIX, modelId, setting.quality);
  writeCookieIfDefined(
    IMAGE_ASPECT_COOKIE_PREFIX,
    modelId,
    setting.aspectRatio
  );
  writeCookieIfDefined(IMAGE_STYLE_COOKIE_PREFIX, modelId, setting.style);
};

export const writeVideoGenSettingCookies = (
  modelId: string,
  setting: VideoGenSetting
): void => {
  writeCookieIfDefined(
    VIDEO_ASPECT_COOKIE_PREFIX,
    modelId,
    setting.aspectRatio
  );
  writeCookieIfDefined(VIDEO_DURATION_COOKIE_PREFIX, modelId, setting.duration);
  writeCookieIfDefined(
    VIDEO_RESOLUTION_COOKIE_PREFIX,
    modelId,
    setting.resolution
  );
  writeCookieIfDefined(VIDEO_MODE_COOKIE_PREFIX, modelId, setting.mode);
};
