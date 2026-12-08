import type {
  ImageGenSetting,
  ThinkingSetting,
  VideoGenSetting,
} from "@/lib/ai/models";
import {
  DEFAULT_CHAT_MODEL,
  getDefaultImageGenSetting,
  getDefaultThinkingSetting,
  getDefaultVideoGenSetting,
  IMAGE_ASPECT_COOKIE_PREFIX,
  IMAGE_QUALITY_COOKIE_PREFIX,
  IMAGE_STYLE_COOKIE_PREFIX,
  parseImageGenSettingFromCookie,
  parseThinkingSettingFromCookie,
  parseVideoGenSettingFromCookie,
  THINKING_COOKIE_PREFIX,
  VIDEO_ASPECT_COOKIE_PREFIX,
  VIDEO_DURATION_COOKIE_PREFIX,
  VIDEO_MODE_COOKIE_PREFIX,
  VIDEO_RESOLUTION_COOKIE_PREFIX,
} from "@/lib/ai/models";
import { isSelectableChatModel } from "@/lib/chat/chat-model";

/** Reads one cookie by name; the server and the tests plug in their own source. */
export type CookieReader = (name: string) => string | undefined;

export type ModelSettings = {
  thinkingSetting?: ThinkingSetting;
  imageGenSetting?: ImageGenSetting;
  videoGenSetting?: VideoGenSetting;
};

/** The last model the user picked: the model of a new empty chat. */
export const CHAT_MODEL_COOKIE = "chat-model";

/** The cookie's model when it is usable, otherwise the default for new chats. */
export const readDefaultChatModelId = (read: CookieReader): string => {
  const cookieModelId = read(CHAT_MODEL_COOKIE);
  return cookieModelId && isSelectableChatModel(cookieModelId)
    ? cookieModelId
    : DEFAULT_CHAT_MODEL;
};

/** The saved settings of `modelId`, each falling back to that model's defaults. */
export const readInitialModelSettings = (
  read: CookieReader,
  modelId: string
): ModelSettings => {
  const readForModel = (prefix: string): string | undefined =>
    read(`${prefix}-${modelId}`);

  return {
    thinkingSetting:
      parseThinkingSettingFromCookie(
        modelId,
        readForModel(THINKING_COOKIE_PREFIX)
      ) ?? getDefaultThinkingSetting(modelId),
    imageGenSetting:
      parseImageGenSettingFromCookie(
        modelId,
        readForModel(IMAGE_QUALITY_COOKIE_PREFIX),
        readForModel(IMAGE_ASPECT_COOKIE_PREFIX),
        readForModel(IMAGE_STYLE_COOKIE_PREFIX)
      ) ?? getDefaultImageGenSetting(modelId),
    videoGenSetting:
      parseVideoGenSettingFromCookie(modelId, {
        aspectRatio: readForModel(VIDEO_ASPECT_COOKIE_PREFIX),
        duration: readForModel(VIDEO_DURATION_COOKIE_PREFIX),
        resolution: readForModel(VIDEO_RESOLUTION_COOKIE_PREFIX),
        mode: readForModel(VIDEO_MODE_COOKIE_PREFIX),
      }) ?? getDefaultVideoGenSetting(modelId),
  };
};
