import { z } from "zod/v4";

import { openEnum } from "@/server/api/_kit/open-enum";

/**
 * Providers known when this version of the API was written. A unit test
 * checks the list against the model registry.
 */
export const KNOWN_MODEL_PROVIDERS = [
  "openai",
  "google",
  "anthropic",
  "xai",
  "bfl",
  "recraft",
  "klingai",
  "bytedance",
  "deepseek",
  "perplexity",
  "moonshotai",
  "alibaba",
  "meta",
  "mistral",
  "zai",
  "minimax",
  "xiaomi",
  "microsoft",
] as const;

export const KNOWN_MODEL_KINDS = ["text", "image", "video"] as const;

export const KNOWN_THINKING_LEVELS = [
  "auto",
  "quick",
  "standard",
  "extended",
] as const;

export const KNOWN_THINKING_SETTING_TYPES = ["effort", "budget"] as const;

export const KNOWN_MEDIA_SETTING_KEYS = [
  "aspectRatio",
  "quality",
  "duration",
  "resolution",
  "mode",
] as const;

export const KNOWN_VIDEO_IMAGE_INPUTS = [
  "optional",
  "required",
  "unsupported",
] as const;

const meterLevelSchema = z.number().int().min(0).max(3).nullable();

const thinkingSettingSchema = z.object({
  type: openEnum(KNOWN_THINKING_SETTING_TYPES),
  value: z.union([z.string(), z.number()]),
});

const thinkingSchema = z.object({
  options: z.array(
    z.object({
      level: openEnum(KNOWN_THINKING_LEVELS),
      label: z.string(),
      description: z.string(),
      setting: thinkingSettingSchema,
    })
  ),
  defaultSetting: thinkingSettingSchema,
});

const mediaSettingSchema = z.object({
  key: openEnum(KNOWN_MEDIA_SETTING_KEYS).meta({
    description: `The field of \`settings.image\` or \`settings.video\` of a turn. One of: ${KNOWN_MEDIA_SETTING_KEYS.join(", ")}. Clients must accept other values.`,
  }),
  title: z.string(),
  values: z.array(
    z.object({
      value: z.string(),
      label: z.string(),
      aspectRatio: z.string().nullable().meta({
        description:
          "`W:H` of an `aspectRatio` value, to draw its shape; null for `auto` and for other settings.",
      }),
    })
  ),
  defaultValue: z.string(),
  isLocked: z.boolean().meta({ description: "One value only: show it." }),
});

const modelCapabilitiesSchema = z.object({
  reasoning: z.boolean(),
  attachments: z.boolean(),
  imageGeneration: z.boolean(),
  videoGeneration: z.boolean(),
  toolCalling: z.boolean(),
  pdfInput: z.boolean().meta({ description: "A PDF can be attached." }),
});

export const modelSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  provider: openEnum(KNOWN_MODEL_PROVIDERS).nullable(),
  kind: openEnum(KNOWN_MODEL_KINDS).meta({
    description: `The tab of the model picker. One of: ${KNOWN_MODEL_KINDS.join(", ")}. Clients must accept other values.`,
  }),
  popularRank: z.number().int().nonnegative().nullable().meta({
    description:
      "Place in the popular group of its kind on the picker's first screen for a new chat, 0 first; null when not in it. The website then puts a selected model of that kind that is not in the group at its top, in place of the last one.",
  }),
  capabilities: modelCapabilitiesSchema,
  thinking: thinkingSchema.nullable(),
  mediaSettings: z.array(mediaSettingSchema).meta({
    description:
      "What a picture or video model lets the user choose; empty for other models. The server may adjust a combination a provider does not take.",
  }),
  maxSourceImages: z.number().int().nonnegative().meta({
    description:
      "How many pictures the model works from. A picture model takes the attached pictures of the message: with a limit of 1 the last one, else the first N. A video model takes the first one. A chat model takes the first N of those an edit asked in the chat works from. 0: none (a chat model with 0 may still read an attached picture if `attachments` is true).",
  }),
  videoImageInput: openEnum(KNOWN_VIDEO_IMAGE_INPUTS).nullable(),
  speedLevel: meterLevelSchema.meta({
    description: "0 to 3, higher is faster; null when unknown.",
  }),
  priceLevel: meterLevelSchema.meta({
    description: "0 to 3, higher is dearer; null when unknown.",
  }),
  successorId: z.string().nullable().meta({
    description:
      "Null for a current model, else the id of the model that replaced it.",
  }),
});

export const modelListSchema = z.object({
  defaultModelId: z.string(),
  items: z.array(modelSchema).meta({
    description:
      "In the order of the picker's full list: text, picture, then video models; within a kind the current ones by popularity, then the old versions (`successorId` set).",
  }),
});

export type Model = z.infer<typeof modelSchema>;
export type ModelList = z.infer<typeof modelListSchema>;
