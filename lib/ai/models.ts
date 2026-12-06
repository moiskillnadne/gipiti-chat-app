import type { GoogleGenerativeAIProviderOptions } from "@ai-sdk/google";
import type { SharedV2ProviderOptions } from "@ai-sdk/provider";

export const DEFAULT_CHAT_MODEL: string = "gpt-6-luna";

export type ChatModelCapabilities = {
  reasoning?: boolean;
  attachments?: boolean;
  imageGeneration?: boolean;
  videoGeneration?: boolean;
  /**
   * Whether the model supports function calling. Undefined = supported.
   * Perplexity Sonar models have search built in and reject tool definitions,
   * so they run without the app tool set.
   */
  toolCalling?: boolean;
  /**
   * Whether the model accepts PDF file parts. Undefined = supported. A model
   * that rejects them (Qwen 4 Max answers with a hard "Only image file parts
   * are supported" error) gets its PDFs replaced by a text note before the
   * request, and the attach menu stops offering PDF.
   */
  pdfInput?: boolean;
};

export type ModelProvider =
  | "openai"
  | "google"
  | "anthropic"
  | "xai"
  | "bfl"
  | "recraft"
  | "klingai"
  | "bytedance"
  | "deepseek"
  | "perplexity"
  | "moonshotai"
  | "alibaba"
  | "meta"
  | "mistral"
  | "zai"
  | "minimax"
  | "xiaomi"
  | "microsoft";

export type ThinkingEffortConfig = {
  type: "effort";
  values: readonly string[];
  default: string;
};

export type ThinkingBudgetPreset = {
  value: number;
  label: string;
};

export type ThinkingBudgetConfig = {
  type: "budget";
  presets: readonly ThinkingBudgetPreset[];
  default: number;
};

export type ThinkingConfig = ThinkingEffortConfig | ThinkingBudgetConfig;

export type ChatModel = {
  id: string;
  name: string;
  description: string;
  provider?: ModelProvider;
  capabilities?: ChatModelCapabilities;
  showInUI?: boolean;
  thinkingConfig?: ThinkingConfig;
  providerOptions?: SharedV2ProviderOptions;
  imageGenConfig?: ImageGenConfig;
  videoGenConfig?: VideoGenConfig;
};

export type ThinkingSettingEffort = {
  type: "effort";
  value: string;
};

export type ThinkingSettingBudget = {
  type: "budget";
  value: number;
};

export type ThinkingSetting = ThinkingSettingEffort | ThinkingSettingBudget;

export const FALLBACK_THINKING_EFFORT = "auto" as const;
export const THINKING_COOKIE_PREFIX = "thinking-v2" as const;

// Image generation setting types
export type ImageGenOption = { value: string; labelKey: string };
export type ImageGenQualityConfig = {
  options: readonly ImageGenOption[];
  default: string;
};
export type ImageGenAspectRatioConfig = {
  options: readonly ImageGenOption[];
  default: string;
};
export type ImageGenStyleConfig = {
  options: readonly ImageGenOption[];
  default: string;
};
export type ImageGenConfig = {
  quality?: ImageGenQualityConfig;
  aspectRatio?: ImageGenAspectRatioConfig;
  style?: ImageGenStyleConfig;
  /**
   * Provider USD cost of one generation at the defaults above, from the AI
   * Gateway catalog. Sets the minimum balance for a turn; without it the
   * per-mode floor in lib/billing/constants.ts applies.
   */
  estimatedCostUsd?: number;
};
export type ImageGenSetting = {
  quality?: string;
  aspectRatio?: string;
  style?: string;
};

/** OpenAI image sizes are concrete pixel dims — map them to aspect tokens. */
export const IMAGE_SIZE_TO_ASPECT: Record<string, string> = {
  "1024x1024": "1:1",
  "1536x1024": "3:2",
  "1024x1536": "2:3",
};

/**
 * Normalize an aspect setting value to a "W:H" token for display and preview
 * sizing. "auto" (model decides) has no fixed shape and returns undefined.
 */
export const normalizeAspectRatio = (
  value: string | undefined
): string | undefined => {
  if (!value || value === "auto") {
    return;
  }
  return IMAGE_SIZE_TO_ASPECT[value] ?? value;
};

export const IMAGE_QUALITY_COOKIE_PREFIX = "image-quality" as const;
export const IMAGE_ASPECT_COOKIE_PREFIX = "image-aspect" as const;
export const IMAGE_STYLE_COOKIE_PREFIX = "image-style" as const;

// Video generation config — how a model accepts an image attachment:
// "required" (image-to-video), "optional" (used when present), or
// "unsupported" (text-to-video only; attachments must stay disabled).
export type VideoImageInput = "optional" | "required" | "unsupported";

/** One user-facing option group (same shape as image sections). */
export type VideoGenOptionSection = {
  options: readonly ImageGenOption[];
  default: string;
};

export type VideoGenConfig = {
  gatewayModelId: string;
  /** Fallback clip length when the model has no duration section/setting. */
  durationSeconds: number;
  imageInput: VideoImageInput;
  aspectRatio?: VideoGenOptionSection;
  /** Clip length choices; values are seconds as strings ("5", "10"). */
  duration?: VideoGenOptionSection;
  /** Output resolution tokens ("480p" | "720p" | "1080p"). */
  resolution?: VideoGenOptionSection;
  /** Kling render mode ("std" | "pro") — its quality knob. */
  mode?: VideoGenOptionSection;
  /**
   * Provider USD cost of one clip at the defaults above (and the default
   * duration), from the AI Gateway catalog. Sets the minimum balance for a
   * turn; without it the per-mode floor in lib/billing/constants.ts applies.
   */
  estimatedCostUsd?: number;
};

/** Per-request user choice, validated against the model's VideoGenConfig. */
export type VideoGenSetting = {
  aspectRatio?: string;
  duration?: string;
  resolution?: string;
  mode?: string;
};

export const VIDEO_ASPECT_COOKIE_PREFIX = "video-aspect" as const;
export const VIDEO_DURATION_COOKIE_PREFIX = "video-duration" as const;
export const VIDEO_RESOLUTION_COOKIE_PREFIX = "video-resolution" as const;
export const VIDEO_MODE_COOKIE_PREFIX = "video-mode" as const;

const GOOGLE_IMAGE_GEN_CONFIG: ImageGenConfig = {
  quality: {
    options: [
      { value: "1K", labelKey: "standard" },
      { value: "2K", labelKey: "hd" },
      { value: "4K", labelKey: "ultra" },
    ],
    default: "2K",
  },
  aspectRatio: {
    options: [
      { value: "1:1", labelKey: "square" },
      { value: "16:9", labelKey: "landscape169" },
      { value: "9:16", labelKey: "portrait916" },
      { value: "3:2", labelKey: "wide32" },
      { value: "2:3", labelKey: "tall23" },
      { value: "4:3", labelKey: "standard43" },
      { value: "3:4", labelKey: "standard34" },
      { value: "5:4", labelKey: "photo54" },
      { value: "4:5", labelKey: "photo45" },
      { value: "21:9", labelKey: "ultrawide" },
    ],
    default: "1:1",
  },
};

// Nano Banana Lite only accepts 1K output — 2K/4K return a 400 from Google
// ("Image size 2K is not supported for this model").
const GOOGLE_LITE_IMAGE_GEN_CONFIG: ImageGenConfig = {
  quality: {
    options: [{ value: "1K", labelKey: "standard" }],
    default: "1K",
  },
  aspectRatio: GOOGLE_IMAGE_GEN_CONFIG.aspectRatio,
};

const OPENAI_IMAGE_GEN_CONFIG: ImageGenConfig = {
  quality: {
    options: [
      { value: "auto", labelKey: "auto" },
      { value: "low", labelKey: "low" },
      { value: "medium", labelKey: "medium" },
      { value: "high", labelKey: "high" },
    ],
    default: "auto",
  },
  aspectRatio: {
    options: [
      { value: "auto", labelKey: "auto" },
      { value: "1024x1024", labelKey: "square" },
      { value: "1536x1024", labelKey: "landscape" },
      { value: "1024x1536", labelKey: "portrait" },
    ],
    default: "1024x1024",
  },
};

// Grok Imagine accepts aspect_ratio (xAI docs also list exotic 2:1/20:9
// variants, kept out of the grid) with a 16:9 provider default.
const XAI_IMAGE_GEN_CONFIG: ImageGenConfig = {
  aspectRatio: {
    options: [
      { value: "16:9", labelKey: "landscape169" },
      { value: "9:16", labelKey: "portrait916" },
      { value: "1:1", labelKey: "square" },
      { value: "4:3", labelKey: "standard43" },
      { value: "3:4", labelKey: "standard34" },
      { value: "3:2", labelKey: "wide32" },
      { value: "2:3", labelKey: "tall23" },
    ],
    default: "16:9",
  },
};

// Flux Kontext accepts any ratio between 21:9 and 9:21 (BFL API spec;
// 16:9 verified through the gateway 2026-07). Flux 2 Max has NO settings:
// its API takes only width/height, and both aspectRatio and
// providerOptions.bfl dims are silently ignored by the gateway (verified) —
// so it gets no imageGenConfig rather than placebo controls.
const FLUX_KONTEXT_IMAGE_GEN_CONFIG: ImageGenConfig = {
  aspectRatio: {
    options: [
      { value: "1:1", labelKey: "square" },
      { value: "16:9", labelKey: "landscape169" },
      { value: "9:16", labelKey: "portrait916" },
      { value: "3:2", labelKey: "wide32" },
      { value: "2:3", labelKey: "tall23" },
      { value: "4:3", labelKey: "standard43" },
      { value: "3:4", labelKey: "standard34" },
      { value: "21:9", labelKey: "ultrawide" },
      { value: "9:21", labelKey: "ultratall" },
    ],
    default: "1:1",
  },
};

const RECRAFT_IMAGE_GEN_CONFIG: ImageGenConfig = {
  aspectRatio: {
    options: [
      { value: "1:1", labelKey: "square" },
      { value: "4:3", labelKey: "standard43" },
      { value: "3:4", labelKey: "standard34" },
      { value: "16:9", labelKey: "landscape169" },
      { value: "9:16", labelKey: "portrait916" },
      { value: "3:2", labelKey: "wide32" },
      { value: "2:3", labelKey: "tall23" },
    ],
    default: "1:1",
  },
};

const BYTEDANCE_IMAGE_GEN_CONFIG: ImageGenConfig = {
  aspectRatio: {
    options: [
      { value: "1:1", labelKey: "square" },
      { value: "4:3", labelKey: "standard43" },
      { value: "3:4", labelKey: "standard34" },
      { value: "16:9", labelKey: "landscape169" },
      { value: "9:16", labelKey: "portrait916" },
      { value: "3:2", labelKey: "wide32" },
      { value: "2:3", labelKey: "tall23" },
      { value: "21:9", labelKey: "ultrawide" },
    ],
    default: "1:1",
  },
};

// MAI-Image 2.7 / 2.7 Flash and FLUX 3 Image Klein: three ratios, all probed
// 2026-11-20 on text-to-image and on an edit (1:1 -> 1024x1024, 16:9 ->
// 1360x768, 9:16 -> 768x1360). Ratios beyond these were not probed.
const THREE_RATIO_IMAGE_GEN_CONFIG: ImageGenConfig = {
  aspectRatio: {
    options: [
      { value: "1:1", labelKey: "square" },
      { value: "16:9", labelKey: "landscape169" },
      { value: "9:16", labelKey: "portrait916" },
    ],
    default: "1:1",
  },
};

// User-facing video sections. Values verified against the Vercel AI Gateway
// video docs + provider docs (2026-07); the gateway forwards params verbatim
// and enforces support server-side, so only documented values are offered.

const VIDEO_ASPECT_OPTIONS: Record<string, ImageGenOption> = {
  "16:9": { value: "16:9", labelKey: "landscape169" },
  "9:16": { value: "9:16", labelKey: "portrait916" },
  "1:1": { value: "1:1", labelKey: "square" },
  "4:3": { value: "4:3", labelKey: "standard43" },
  "3:4": { value: "3:4", labelKey: "standard34" },
  "3:2": { value: "3:2", labelKey: "wide32" },
  "2:3": { value: "2:3", labelKey: "tall23" },
  "21:9": { value: "21:9", labelKey: "ultrawide" },
};

const videoDurationOption = (seconds: number): ImageGenOption => ({
  value: String(seconds),
  labelKey: `duration${seconds}`,
});

// Veo 3.1: 16:9/9:16, 4/6/8s, 720p/1080p — 1080p requires an 8s clip
// (validateVideoGenSetting coerces the duration).
const VEO_VIDEO_GEN_SECTIONS = {
  aspectRatio: {
    options: [VIDEO_ASPECT_OPTIONS["16:9"], VIDEO_ASPECT_OPTIONS["9:16"]],
    default: "16:9",
  },
  duration: {
    options: [4, 6, 8].map(videoDurationOption),
    default: "8",
  },
  resolution: {
    options: [
      { value: "720p", labelKey: "res720" },
      { value: "1080p", labelKey: "res1080" },
    ],
    default: "720p",
  },
} satisfies Partial<VideoGenConfig>;

// Grok Imagine 1.5: 7 ratios, 1-15s (subset offered), 480p/720p via
// providerOptions.xai.resolution. For i2v the ratio must be omitted — the
// model follows the input image and an explicit ratio stretches it.
const GROK_VIDEO_GEN_SECTIONS = {
  aspectRatio: {
    options: [
      VIDEO_ASPECT_OPTIONS["16:9"],
      VIDEO_ASPECT_OPTIONS["9:16"],
      VIDEO_ASPECT_OPTIONS["1:1"],
      VIDEO_ASPECT_OPTIONS["4:3"],
      VIDEO_ASPECT_OPTIONS["3:4"],
      VIDEO_ASPECT_OPTIONS["3:2"],
      VIDEO_ASPECT_OPTIONS["2:3"],
    ],
    default: "16:9",
  },
  duration: {
    options: [4, 8, 12].map(videoDurationOption),
    default: "8",
  },
  resolution: {
    options: [
      { value: "480p", labelKey: "res480" },
      { value: "720p", labelKey: "res720" },
    ],
    default: "480p",
  },
} satisfies Partial<VideoGenConfig>;

// Kling: 16:9/9:16/1:1 (t2v only — i2v follows the input image), 5s/10s,
// std/pro mode via providerOptions.klingai.mode.
const KLING_VIDEO_GEN_SECTIONS = {
  aspectRatio: {
    options: [
      VIDEO_ASPECT_OPTIONS["16:9"],
      VIDEO_ASPECT_OPTIONS["9:16"],
      VIDEO_ASPECT_OPTIONS["1:1"],
    ],
    default: "16:9",
  },
  duration: {
    options: [5, 10].map(videoDurationOption),
    default: "5",
  },
  mode: {
    options: [
      { value: "std", labelKey: "modeStd" },
      { value: "pro", labelKey: "modePro" },
    ],
    default: "std",
  },
} satisfies Partial<VideoGenConfig>;

const KLING_I2V_VIDEO_GEN_SECTIONS = {
  duration: KLING_VIDEO_GEN_SECTIONS.duration,
  mode: KLING_VIDEO_GEN_SECTIONS.mode,
} satisfies Partial<VideoGenConfig>;

// Seedance 2.0: 6 ratios, 5s/10s. Resolution stays on the provider default
// (720p) — the gateway documents pixel-dim values that clash with portrait
// ratios, so it is not exposed until verified.
const SEEDANCE_VIDEO_GEN_SECTIONS = {
  aspectRatio: {
    options: [
      VIDEO_ASPECT_OPTIONS["16:9"],
      VIDEO_ASPECT_OPTIONS["9:16"],
      VIDEO_ASPECT_OPTIONS["1:1"],
      VIDEO_ASPECT_OPTIONS["4:3"],
      VIDEO_ASPECT_OPTIONS["3:4"],
      VIDEO_ASPECT_OPTIONS["21:9"],
    ],
    default: "16:9",
  },
  duration: {
    options: [5, 10].map(videoDurationOption),
    default: "5",
  },
} satisfies Partial<VideoGenConfig>;

// Flux 3 Video: 21:9/16:9/4:3/1:1/3:4/9:16 (its 2:1 has no option token here),
// 5-20s, hd/fhd. Resolution is not exposed: the video handler only forwards a
// resolution token for google/veo, so a picker here would never reach the
// gateway.
const FLUX_VIDEO_GEN_SECTIONS = {
  aspectRatio: {
    options: [
      VIDEO_ASPECT_OPTIONS["16:9"],
      VIDEO_ASPECT_OPTIONS["9:16"],
      VIDEO_ASPECT_OPTIONS["1:1"],
      VIDEO_ASPECT_OPTIONS["4:3"],
      VIDEO_ASPECT_OPTIONS["3:4"],
      VIDEO_ASPECT_OPTIONS["21:9"],
    ],
    default: "16:9",
  },
  duration: {
    options: [5, 10].map(videoDurationOption),
    default: "5",
  },
} satisfies Partial<VideoGenConfig>;

// Wan 3.0: up to 30s clips with native audio. Ratios 16:9/9:16/1:1/4:3/3:4
// (Replicate/OpenRouter docs, not the Vercel page) and whole-second durations
// 2-30s (Vercel changelog + fal) — checked 2026-10.
// Probed 2026-10-29 with the exact request the app sends (prompt only, 9:16,
// 5s, no resolution): the clip came back 1080x1920 with audio, i.e. aspectRatio
// is honoured and the gateway defaults to 1080p at $0.20/s ($1.00 per 5s), and
// generation took 130s. Only 5s is offered: a 10s clip at that default would
// cost $2.00 and likely take ~250s in what was then a 300s function (now 800s)
// that charges only after the upload, so a timeout would leave the gateway
// bill uncharged. Add 10s+ only after timing it on prod, or after pinning a
// lower tier. A lowercase
// top-level resolution "480p" was ignored (gateway warning: "wan3 models only
// support the 480P, 720P, 1080P resolution tiers"); the uppercase token is
// unverified. Resolution is not exposed: the video handler only forwards a
// resolution token for google/veo and xai, so a picker here would do nothing.
const WAN_VIDEO_GEN_SECTIONS = {
  aspectRatio: {
    options: [
      VIDEO_ASPECT_OPTIONS["16:9"],
      VIDEO_ASPECT_OPTIONS["9:16"],
      VIDEO_ASPECT_OPTIONS["1:1"],
      VIDEO_ASPECT_OPTIONS["4:3"],
      VIDEO_ASPECT_OPTIONS["3:4"],
    ],
    default: "16:9",
  },
  duration: {
    options: [5].map(videoDurationOption),
    default: "5",
  },
} satisfies Partial<VideoGenConfig>;

const GPT5_THINKING_CONFIG: ThinkingEffortConfig = {
  type: "effort",
  values: ["auto", "none", "medium", "high"] as const,
  default: "auto",
};

// GPT-6.1 Sol and GPT-6 Astra have no "none" level. The gateway still accepts
// `reasoningEffort: "none"` for them, but probing showed it is silently treated
// as the default effort (same reasoning tokens and cost as "medium"), so a
// "none" option would be a placebo picker.
const GPT6_ALWAYS_REASONING_THINKING_CONFIG: ThinkingEffortConfig = {
  type: "effort",
  values: ["auto", "low", "medium", "high"] as const,
  default: "auto",
};

const GEMINI31_THINKING_CONFIG: ThinkingEffortConfig = {
  type: "effort",
  values: ["auto", "low", "high"] as const,
  default: "auto",
};

const OPUS_THINKING_CONFIG: ThinkingEffortConfig = {
  type: "effort",
  values: ["auto", "low", "medium", "high"] as const,
  default: "auto",
};

export const chatModels: ChatModel[] = [
  {
    id: "grok-4.7",
    name: "grok47.name",
    description: "grok47.description",
    provider: "xai",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
  },
  {
    id: "grok-4.6",
    name: "grok46.name",
    description: "grok46.description",
    provider: "xai",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
  },
  {
    id: "grok-4.5",
    name: "grok45.name",
    description: "grok45.description",
    provider: "xai",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
  },
  {
    id: "grok-4.3",
    name: "grok43.name",
    description: "grok43.description",
    provider: "xai",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
  },
  {
    id: "gpt-6.1-terra",
    name: "gpt61Terra.name",
    description: "gpt61Terra.description",
    provider: "openai",
    capabilities: {
      reasoning: true,
      // Vision only: PDF support is unconfirmed (image input is). The effort picker
      // keeps "none" because secondary sources say Terra supports it (unlike
      // Sol/Astra) — probe that "none" really cuts reasoning tokens, else switch to
      // GPT6_ALWAYS_REASONING_THINKING_CONFIG.
      attachments: true,
    },
    showInUI: true,
    thinkingConfig: GPT5_THINKING_CONFIG,
  },
  {
    id: "gpt-6.2-sol",
    name: "gpt62Sol.name",
    description: "gpt62Sol.description",
    provider: "openai",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
    thinkingConfig: GPT6_ALWAYS_REASONING_THINKING_CONFIG,
  },
  {
    id: "gpt-6.2-astra",
    name: "gpt62Astra.name",
    description: "gpt62Astra.description",
    provider: "openai",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
    thinkingConfig: GPT6_ALWAYS_REASONING_THINKING_CONFIG,
  },
  {
    id: "gpt-6.1-sol",
    name: "gpt61Sol.name",
    description: "gpt61Sol.description",
    provider: "openai",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
    thinkingConfig: GPT6_ALWAYS_REASONING_THINKING_CONFIG,
  },
  {
    id: "gpt-6-astra",
    name: "gpt6Astra.name",
    description: "gpt6Astra.description",
    provider: "openai",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
    thinkingConfig: GPT6_ALWAYS_REASONING_THINKING_CONFIG,
  },
  {
    id: "gpt-6-sol",
    name: "gpt6Sol.name",
    description: "gpt6Sol.description",
    provider: "openai",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
    thinkingConfig: GPT5_THINKING_CONFIG,
  },
  {
    id: "gpt-6-luna",
    name: "gpt6Luna.name",
    description: "gpt6Luna.description",
    provider: "openai",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
  },
  {
    id: "gpt-5.6-sol",
    name: "gpt56Sol.name",
    description: "gpt56Sol.description",
    provider: "openai",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
    thinkingConfig: GPT5_THINKING_CONFIG,
  },
  {
    id: "gpt-5.6-terra",
    name: "gpt56Terra.name",
    description: "gpt56Terra.description",
    provider: "openai",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
    thinkingConfig: GPT5_THINKING_CONFIG,
  },
  {
    id: "gpt-5.6-luna",
    name: "gpt56Luna.name",
    description: "gpt56Luna.description",
    provider: "openai",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
  },
  {
    id: "gpt-5.5",
    name: "gpt55.name",
    description: "gpt55.description",
    provider: "openai",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
    thinkingConfig: GPT5_THINKING_CONFIG,
  },
  {
    id: "gpt-5.4-mini",
    name: "gpt54Mini.name",
    description: "gpt54Mini.description",
    provider: "openai",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
  },
  {
    id: "gpt-5.4-nano",
    name: "gpt54Nano.name",
    description: "gpt54Nano.description",
    provider: "openai",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
  },
  {
    id: "gpt-codex-5.3",
    name: "gptCodex53.name",
    description: "gptCodex53.description",
    provider: "openai",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
    thinkingConfig: GPT5_THINKING_CONFIG,
  },
  {
    id: "gemini-4-neon",
    name: "gemini4Neon.name",
    description: "gemini4Neon.description",
    provider: "google",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
    thinkingConfig: GEMINI31_THINKING_CONFIG,
  },
  {
    id: "gemini-4-hydrogen",
    name: "gemini4Hydrogen.name",
    description: "gemini4Hydrogen.description",
    provider: "google",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
    thinkingConfig: GEMINI31_THINKING_CONFIG,
  },
  {
    id: "gemini-4-carbon",
    name: "gemini4Carbon.name",
    description: "gemini4Carbon.description",
    provider: "google",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
    // "low" switches thinking off entirely on this model (probed 2026-11-20),
    // unlike Neon and Hydrogen where it is a lighter level.
    thinkingConfig: GEMINI31_THINKING_CONFIG,
  },
  {
    id: "gemini-4-argon",
    name: "gemini4Argon.name",
    description: "gemini4Argon.description",
    provider: "google",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
    thinkingConfig: GEMINI31_THINKING_CONFIG,
  },
  {
    id: "gemini-3.1-pro",
    name: "gemini31Pro.name",
    description: "gemini31Pro.description",
    provider: "google",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
    thinkingConfig: GEMINI31_THINKING_CONFIG,
  },
  {
    id: "gemini-3.8-flash",
    name: "gemini38Flash.name",
    description: "gemini38Flash.description",
    provider: "google",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
    thinkingConfig: GEMINI31_THINKING_CONFIG,
  },
  {
    id: "gemini-3.7-flash",
    name: "gemini37Flash.name",
    description: "gemini37Flash.description",
    provider: "google",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
    thinkingConfig: GEMINI31_THINKING_CONFIG,
  },
  {
    id: "gemini-3.6-flash",
    name: "gemini36Flash.name",
    description: "gemini36Flash.description",
    provider: "google",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
    thinkingConfig: GEMINI31_THINKING_CONFIG,
  },
  {
    id: "gemini-3.5-flash",
    name: "gemini35Flash.name",
    description: "gemini35Flash.description",
    provider: "google",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
    thinkingConfig: GEMINI31_THINKING_CONFIG,
  },
  {
    id: "gemini-3.5-flash-lite",
    name: "gemini35FlashLite.name",
    description: "gemini35FlashLite.description",
    provider: "google",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
    thinkingConfig: GEMINI31_THINKING_CONFIG,
  },
  {
    id: "nano-banana-2.1",
    name: "nanoBanana21.name",
    description: "nanoBanana21.description",
    provider: "google",
    capabilities: {
      reasoning: true,
      attachments: true,
      imageGeneration: true,
    },
    showInUI: true,
    // Served as a language model (generateText/streamText + result.files),
    // like gemini-3.1-flash-image. Outputs 1K/2K/4K only — no 512 tier.
    providerOptions: {
      google: {
        mediaResolution: "MEDIA_RESOLUTION_HIGH",
        imageConfig: {
          imageSize: "2K",
          aspectRatio: "16:9",
        },
      } satisfies GoogleGenerativeAIProviderOptions,
    },
    imageGenConfig: GOOGLE_IMAGE_GEN_CONFIG,
  },
  {
    id: "gemini-3-pro-image",
    name: "gemini3ProImage.name",
    description: "gemini3ProImage.description",
    provider: "google",
    capabilities: {
      reasoning: true,
      attachments: true,
      imageGeneration: true,
    },
    showInUI: true,
    providerOptions: {
      google: {
        // No mediaResolution here: Google rejects it on gemini-3-pro-image
        // with 400 "Request contains an invalid argument." (both vertex and
        // google gateway backends, probed 2026-07-25), which failed every
        // direct-path generation. Flash/Lite still accept it.
        imageConfig: {
          imageSize: "2K",
          aspectRatio: "16:9",
        },
      } satisfies GoogleGenerativeAIProviderOptions,
    },
    imageGenConfig: GOOGLE_IMAGE_GEN_CONFIG,
  },
  {
    id: "gemini-3.1-flash-image",
    name: "gemini31FlashImage.name",
    description: "gemini31FlashImage.description",
    provider: "google",
    capabilities: {
      reasoning: true,
      attachments: true,
      imageGeneration: true,
    },
    showInUI: true,
    providerOptions: {
      google: {
        mediaResolution: "MEDIA_RESOLUTION_HIGH",
        imageConfig: {
          imageSize: "2K",
          aspectRatio: "16:9",
        },
      } satisfies GoogleGenerativeAIProviderOptions,
    },
    imageGenConfig: GOOGLE_IMAGE_GEN_CONFIG,
  },
  {
    id: "gemini-3.1-flash-lite-image",
    name: "gemini31FlashLiteImage.name",
    description: "gemini31FlashLiteImage.description",
    provider: "google",
    capabilities: {
      reasoning: true,
      attachments: true,
      imageGeneration: true,
    },
    showInUI: true,
    providerOptions: {
      google: {
        mediaResolution: "MEDIA_RESOLUTION_HIGH",
        imageConfig: {
          imageSize: "1K",
          aspectRatio: "16:9",
        },
      } satisfies GoogleGenerativeAIProviderOptions,
    },
    imageGenConfig: GOOGLE_LITE_IMAGE_GEN_CONFIG,
  },
  {
    id: "grok-imagine-image-2.0",
    name: "grokImagineImage20.name",
    description: "grokImagineImage20.description",
    provider: "xai",
    capabilities: {
      attachments: true,
      imageGeneration: true,
    },
    showInUI: true,
    imageGenConfig: XAI_IMAGE_GEN_CONFIG,
  },
  {
    id: "grok-imagine-image",
    name: "grokImagineImage.name",
    description: "grokImagineImage.description",
    provider: "xai",
    capabilities: {
      attachments: true,
      imageGeneration: true,
    },
    showInUI: true,
    imageGenConfig: XAI_IMAGE_GEN_CONFIG,
  },
  // GPT Image 2.6: same call path and settings as 2.5. Cost follows the output
  // tokens the model chooses. Measured maximum over the picker (probes
  // 2026-11-20, 256x256 edit input, one sample per case): Sunburst $0.053
  // (high, 1024x1024), Flare $0.094 (auto, 1024x1024). The rest of each
  // estimate is headroom for larger edit inputs and other samples.
  {
    id: "gpt-image-2.6-sunburst",
    name: "gptImage26Sunburst.name",
    description: "gptImage26Sunburst.description",
    provider: "openai",
    capabilities: {
      reasoning: true,
      attachments: true,
      imageGeneration: true,
    },
    showInUI: true,
    providerOptions: {
      openai: {
        imageSize: "1024x1024",
        imageQuality: "hd",
      },
    },
    imageGenConfig: { ...OPENAI_IMAGE_GEN_CONFIG, estimatedCostUsd: 0.1 },
  },
  {
    id: "gpt-image-2.6-flare",
    name: "gptImage26Flare.name",
    description: "gptImage26Flare.description",
    provider: "openai",
    capabilities: {
      reasoning: true,
      attachments: true,
      imageGeneration: true,
    },
    showInUI: true,
    providerOptions: {
      openai: {
        imageSize: "1024x1024",
        imageQuality: "hd",
      },
    },
    imageGenConfig: { ...OPENAI_IMAGE_GEN_CONFIG, estimatedCostUsd: 0.14 },
  },
  {
    id: "gpt-image-2.5-flare",
    name: "gptImage25Flare.name",
    description: "gptImage25Flare.description",
    provider: "openai",
    capabilities: {
      reasoning: true,
      attachments: true,
      imageGeneration: true,
    },
    showInUI: true,
    providerOptions: {
      openai: {
        imageSize: "1024x1024",
        imageQuality: "hd",
      },
    },
    imageGenConfig: OPENAI_IMAGE_GEN_CONFIG,
  },
  {
    id: "gpt-image-2.5-sunburst",
    name: "gptImage25Sunburst.name",
    description: "gptImage25Sunburst.description",
    provider: "openai",
    capabilities: {
      reasoning: true,
      attachments: true,
      imageGeneration: true,
    },
    showInUI: true,
    providerOptions: {
      openai: {
        imageSize: "1024x1024",
        imageQuality: "hd",
      },
    },
    imageGenConfig: OPENAI_IMAGE_GEN_CONFIG,
  },
  {
    id: "gpt-image-2",
    name: "gptImage2.name",
    description: "gptImage2.description",
    provider: "openai",
    capabilities: {
      reasoning: true,
      attachments: true,
      imageGeneration: true,
    },
    showInUI: true,
    providerOptions: {
      openai: {
        imageSize: "1024x1024",
        imageQuality: "hd",
      },
    },
    imageGenConfig: OPENAI_IMAGE_GEN_CONFIG,
  },
  {
    id: "fable-5.2",
    name: "fable52.name",
    description: "fable52.description",
    provider: "anthropic",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
    thinkingConfig: OPUS_THINKING_CONFIG,
  },
  {
    id: "fable-5.1",
    name: "fable51.name",
    description: "fable51.description",
    provider: "anthropic",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
    thinkingConfig: OPUS_THINKING_CONFIG,
  },
  {
    id: "opus-5.5",
    name: "opus55.name",
    description: "opus55.description",
    provider: "anthropic",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
    thinkingConfig: OPUS_THINKING_CONFIG,
  },
  {
    id: "opus-5",
    name: "opus5.name",
    description: "opus5.description",
    provider: "anthropic",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
    thinkingConfig: OPUS_THINKING_CONFIG,
  },
  {
    id: "opus-4.8",
    name: "opus48.name",
    description: "opus48.description",
    provider: "anthropic",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
    thinkingConfig: OPUS_THINKING_CONFIG,
  },
  {
    id: "sonnet-5.5",
    name: "sonnet55.name",
    description: "sonnet55.description",
    provider: "anthropic",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
    thinkingConfig: OPUS_THINKING_CONFIG,
  },
  {
    id: "sonnet-5",
    name: "sonnet5.name",
    description: "sonnet5.description",
    provider: "anthropic",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
    thinkingConfig: OPUS_THINKING_CONFIG,
  },
  {
    id: "sonnet-4.6",
    name: "sonnet46.name",
    description: "sonnet46.description",
    provider: "anthropic",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
    thinkingConfig: OPUS_THINKING_CONFIG,
  },
  {
    id: "haiku-5.5",
    name: "haiku55.name",
    description: "haiku55.description",
    provider: "anthropic",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
    thinkingConfig: OPUS_THINKING_CONFIG,
  },
  {
    id: "haiku-4.5",
    name: "haiku45.name",
    description: "haiku45.description",
    provider: "anthropic",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
    thinkingConfig: OPUS_THINKING_CONFIG,
  },
  {
    id: "deepseek-v4.1-flash-1017",
    name: "deepseekV41Flash1017.name",
    description: "deepseekV41Flash1017.description",
    provider: "deepseek",
    capabilities: {
      reasoning: true,
      // Vision only: the gateway drops PDF parts on DeepSeek V4.1 Flash (verified
      // 2026-09-13); this dated snapshot is assumed to behave the same.
      attachments: true,
    },
    showInUI: true,
  },
  {
    id: "deepseek-v4.1-flash",
    name: "deepseekV41Flash.name",
    description: "deepseekV41Flash.description",
    provider: "deepseek",
    capabilities: {
      reasoning: true,
      // Vision only: the gateway forwards images but silently drops PDF parts
      // (verified 2026-09-13), same situation as the Alibaba/Moonshot models.
      attachments: true,
    },
    showInUI: true,
  },
  {
    id: "deepseek-v4-pro",
    name: "deepseekV4Pro.name",
    description: "deepseekV4Pro.description",
    provider: "deepseek",
    capabilities: {
      reasoning: true,
    },
    showInUI: true,
  },
  {
    id: "deepseek-v4-flash",
    name: "deepseekV4Flash.name",
    description: "deepseekV4Flash.description",
    provider: "deepseek",
    capabilities: {
      reasoning: true,
    },
    showInUI: true,
  },
  {
    id: "kimi-k3.1-pro",
    name: "kimiK31Pro.name",
    description: "kimiK31Pro.description",
    provider: "moonshotai",
    capabilities: {
      reasoning: true,
      // Vision only: PDF support is unconfirmed — the gateway silently drops PDF
      // parts for models without it (same as the Alibaba/Moonshot models).
      attachments: true,
    },
    showInUI: true,
  },
  {
    id: "kimi-k3-fast",
    name: "kimiK3Fast.name",
    description: "kimiK3Fast.description",
    provider: "moonshotai",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
  },
  {
    id: "qwen4-max",
    name: "qwen4Max.name",
    description: "qwen4Max.description",
    provider: "alibaba",
    capabilities: {
      reasoning: true,
      attachments: true,
      // Images only: a PDF part fails with "Only image file parts are
      // supported" (probed 2026-11-20, rejected before any charge). Thinking is
      // always on; top-level reasoningEffort is silently ignored, so there is no
      // picker.
      pdfInput: false,
    },
    showInUI: true,
  },
  {
    id: "qwen3.8-max-prime",
    name: "qwen38MaxPrime.name",
    description: "qwen38MaxPrime.description",
    provider: "alibaba",
    capabilities: {
      reasoning: true,
      // Vision only: PDF support is unconfirmed — the gateway silently drops PDF
      // parts for models without it (same as the Alibaba/Moonshot models).
      attachments: true,
    },
    showInUI: true,
  },
  {
    id: "qwen3.8-max",
    name: "qwen38Max.name",
    description: "qwen38Max.description",
    provider: "alibaba",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
  },
  {
    id: "qwen3.8-flash",
    name: "qwen38Flash.name",
    description: "qwen38Flash.description",
    provider: "alibaba",
    capabilities: {
      reasoning: true,
      // Vision only: PDF support is unconfirmed — the gateway silently drops PDF
      // parts for models without it (same as the Alibaba/Moonshot models).
      attachments: true,
    },
    showInUI: true,
  },
  {
    id: "qwen3.7-flash",
    name: "qwen37Flash.name",
    description: "qwen37Flash.description",
    provider: "alibaba",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
  },
  {
    id: "muse-ember",
    name: "museEmber.name",
    description: "museEmber.description",
    provider: "meta",
    capabilities: {
      reasoning: true,
      // Images and PDF both read (probed 2026-11-20). The reasoning is hidden
      // and always billed; reasoningEffort is silently ignored, so no picker.
      attachments: true,
    },
    showInUI: true,
  },
  {
    id: "muse-wonder-1.0",
    name: "museWonder10.name",
    description: "museWonder10.description",
    provider: "meta",
    capabilities: {
      reasoning: true,
      // Image input confirmed; PDF input is claimed by the Vercel changelog only
      // via a mirror (secondary source).
      attachments: true,
    },
    showInUI: true,
  },
  {
    id: "muse-spark-1.3",
    name: "museSpark13.name",
    description: "museSpark13.description",
    provider: "meta",
    capabilities: {
      reasoning: true,
      // Vision only: PDF support is unconfirmed (Vercel lists no capability
      // metadata for this model).
      attachments: true,
    },
    showInUI: true,
  },
  {
    id: "mistral-large-4",
    name: "mistralLarge4.name",
    description: "mistralLarge4.description",
    provider: "mistral",
    capabilities: {
      reasoning: true,
      // Text + image input; PDF support is unconfirmed.
      attachments: true,
    },
    showInUI: true,
  },
  {
    id: "glm-5.3",
    name: "glm53.name",
    description: "glm53.description",
    provider: "zai",
    capabilities: {
      // Text-only model (no image or PDF input) — no attachments.
      reasoning: true,
    },
    showInUI: true,
  },
  {
    id: "minimax-m3.1-flash",
    name: "minimaxM31Flash.name",
    description: "minimaxM31Flash.description",
    provider: "minimax",
    capabilities: {
      reasoning: true,
      // Vision only: PDF support is unconfirmed — the gateway silently drops PDF
      // parts for models without it (same as the Alibaba/Moonshot models).
      attachments: true,
    },
    showInUI: true,
  },
  {
    id: "mimo-v2.6-pro",
    name: "mimoV26Pro.name",
    description: "mimoV26Pro.description",
    provider: "xiaomi",
    capabilities: {
      reasoning: true,
      // Vision only: PDF support is unconfirmed — the gateway silently drops PDF
      // parts for models without it (same as the Alibaba/Moonshot models).
      attachments: true,
    },
    showInUI: true,
  },
  {
    id: "sonar",
    name: "sonar.name",
    description: "sonar.description",
    provider: "perplexity",
    capabilities: {
      attachments: true,
      toolCalling: false,
    },
    showInUI: true,
  },
  {
    id: "sonar-pro",
    name: "sonarPro.name",
    description: "sonarPro.description",
    provider: "perplexity",
    capabilities: {
      attachments: true,
      toolCalling: false,
    },
    // Hidden: perplexity/sonar-pro was removed from the gateway catalog (the
    // gateway routes it to plain Sonar), so providers.ts aliases this id to
    // perplexity/sonar (probed 2026-10-29). Kept registered for old
    // chats/cookies.
    showInUI: false,
  },
  {
    id: "sonar-reasoning-pro",
    name: "sonarReasoningPro.name",
    description: "sonarReasoningPro.description",
    provider: "perplexity",
    capabilities: {
      reasoning: true,
      toolCalling: false,
    },
    // Hidden for the same reason as sonar-pro: aliased to perplexity/sonar in
    // providers.ts. `reasoning` only selects nativeReasoningPrompt; with no
    // thinkingConfig no reasoningEffort is sent, and plain Sonar accepted that
    // request (probed 2026-10-29).
    showInUI: false,
  },
  {
    id: "veo-3.1",
    name: "veo31.name",
    description: "veo31.description",
    provider: "google",
    capabilities: {
      videoGeneration: true,
      attachments: true,
    },
    showInUI: true,
    videoGenConfig: {
      gatewayModelId: "google/veo-3.1-generate-001",
      durationSeconds: 8,
      imageInput: "optional",
      ...VEO_VIDEO_GEN_SECTIONS,
    },
  },
  {
    id: "veo-3.1-fast",
    name: "veo31Fast.name",
    description: "veo31Fast.description",
    provider: "google",
    capabilities: {
      videoGeneration: true,
      attachments: true,
    },
    showInUI: true,
    videoGenConfig: {
      gatewayModelId: "google/veo-3.1-fast-generate-001",
      durationSeconds: 8,
      imageInput: "optional",
      ...VEO_VIDEO_GEN_SECTIONS,
    },
  },
  {
    id: "grok-imagine-video",
    name: "grokImagineVideo.name",
    description: "grokImagineVideo.description",
    provider: "xai",
    capabilities: {
      videoGeneration: true,
      attachments: true,
    },
    showInUI: true,
    videoGenConfig: {
      gatewayModelId: "spacexai/grok-imagine-video-1.5",
      durationSeconds: 8,
      // Text-to-video works on this id despite Vercel's docs calling it
      // image-to-video only: a prompt-only 16:9 4 s clip came back 1280x720
      // with audio (probed 2026-10-29). A seed image stays optional.
      imageInput: "optional",
      ...GROK_VIDEO_GEN_SECTIONS,
    },
  },
  {
    id: "grok-imagine-video-lite",
    name: "grokImagineVideoLite.name",
    description: "grokImagineVideoLite.description",
    provider: "xai",
    capabilities: {
      videoGeneration: true,
      attachments: true,
    },
    showInUI: true,
    videoGenConfig: {
      gatewayModelId: "spacexai/grok-imagine-video-1.5-lite",
      durationSeconds: 8,
      // Text-to-video and image-to-video both probed OK 2026-11-20 (480p and
      // 720p through providerOptions.xai.resolution, like the full model).
      imageInput: "optional",
      // Measured maximum: the longest clip offered (12 s) at the 720p rate of
      // $0.03/s plus $0.01 for an image input (probed: a 4 s i2v clip billed
      // $0.01 over t2v) = $0.37. The rest is headroom.
      estimatedCostUsd: 0.4,
      ...GROK_VIDEO_GEN_SECTIONS,
    },
  },
  {
    id: "kling-v3.0-t2v",
    name: "klingV30T2v.name",
    description: "klingV30T2v.description",
    provider: "klingai",
    capabilities: {
      videoGeneration: true,
    },
    showInUI: true,
    videoGenConfig: {
      gatewayModelId: "klingai/kling-v3.0-t2v",
      durationSeconds: 5,
      imageInput: "unsupported",
      ...KLING_VIDEO_GEN_SECTIONS,
    },
  },
  {
    id: "kling-v3.0-i2v",
    name: "klingV30I2v.name",
    description: "klingV30I2v.description",
    provider: "klingai",
    capabilities: {
      videoGeneration: true,
      attachments: true,
    },
    showInUI: true,
    videoGenConfig: {
      gatewayModelId: "klingai/kling-v3.0-i2v",
      durationSeconds: 5,
      imageInput: "required",
      ...KLING_I2V_VIDEO_GEN_SECTIONS,
    },
  },
  {
    id: "kling-v2.6-t2v",
    name: "klingV26T2v.name",
    description: "klingV26T2v.description",
    provider: "klingai",
    capabilities: {
      videoGeneration: true,
    },
    showInUI: true,
    videoGenConfig: {
      gatewayModelId: "klingai/kling-v2.6-t2v",
      durationSeconds: 5,
      imageInput: "unsupported",
      ...KLING_VIDEO_GEN_SECTIONS,
    },
  },
  {
    id: "kling-v2.5-turbo-t2v",
    name: "klingV25TurboT2v.name",
    description: "klingV25TurboT2v.description",
    provider: "klingai",
    capabilities: {
      videoGeneration: true,
    },
    showInUI: true,
    videoGenConfig: {
      gatewayModelId: "klingai/kling-v2.5-turbo-t2v",
      durationSeconds: 5,
      imageInput: "unsupported",
      ...KLING_VIDEO_GEN_SECTIONS,
    },
  },
  {
    id: "seedance-2.5-flash",
    name: "seedance25Flash.name",
    description: "seedance25Flash.description",
    provider: "bytedance",
    capabilities: {
      videoGeneration: true,
      attachments: true,
    },
    showInUI: true,
    videoGenConfig: {
      gatewayModelId: "bytedance/seedance-2.5-flash",
      durationSeconds: 5,
      // Image-to-video probed OK 2026-11-20. With no resolution sent (the
      // handler forwards none for bytedance ids) the gateway renders 720p:
      // a 5 s clip cost $0.7623 (75 s) and the app's 10 s call $1.5183 (88 s).
      // Measured maximum: the 10 s clip, the longest one offered ($1.5183);
      // the rest is headroom.
      imageInput: "optional",
      estimatedCostUsd: 1.6,
      ...SEEDANCE_VIDEO_GEN_SECTIONS,
    },
  },
  {
    id: "seedance-2.5",
    name: "seedance25.name",
    description: "seedance25.description",
    provider: "bytedance",
    capabilities: {
      videoGeneration: true,
      attachments: true,
    },
    showInUI: true,
    videoGenConfig: {
      gatewayModelId: "bytedance/seedance-2.5",
      durationSeconds: 5,
      imageInput: "optional",
      ...SEEDANCE_VIDEO_GEN_SECTIONS,
    },
  },
  {
    id: "seedance-2.0",
    name: "seedance20.name",
    description: "seedance20.description",
    provider: "bytedance",
    capabilities: {
      videoGeneration: true,
      attachments: true,
    },
    showInUI: true,
    videoGenConfig: {
      gatewayModelId: "bytedance/seedance-2.0",
      durationSeconds: 5,
      imageInput: "optional",
      ...SEEDANCE_VIDEO_GEN_SECTIONS,
    },
  },
  {
    id: "seedance-2.0-fast",
    name: "seedance20Fast.name",
    description: "seedance20Fast.description",
    provider: "bytedance",
    capabilities: {
      videoGeneration: true,
      attachments: true,
    },
    showInUI: true,
    videoGenConfig: {
      gatewayModelId: "bytedance/seedance-2.0-fast",
      durationSeconds: 5,
      imageInput: "optional",
      ...SEEDANCE_VIDEO_GEN_SECTIONS,
    },
  },
  {
    id: "wan-v3.0-video",
    name: "wanV30Video.name",
    description: "wanV30Video.description",
    provider: "alibaba",
    capabilities: {
      videoGeneration: true,
    },
    showInUI: true,
    videoGenConfig: {
      gatewayModelId: "alibaba/wan-v3.0-video",
      durationSeconds: 5,
      // Text-to-video only for now: the Vercel changelog documents image
      // inputs as inputReferences, which the video handler does not send (it
      // seeds from prompt.image), so an attachment could be silently ignored.
      imageInput: "unsupported",
      ...WAN_VIDEO_GEN_SECTIONS,
    },
  },
  {
    id: "flux-3-video",
    name: "flux3Video.name",
    description: "flux3Video.description",
    provider: "bfl",
    capabilities: {
      videoGeneration: true,
      attachments: true,
    },
    showInUI: true,
    videoGenConfig: {
      gatewayModelId: "bfl/flux-3-video",
      durationSeconds: 5,
      imageInput: "optional",
      ...FLUX_VIDEO_GEN_SECTIONS,
    },
  },
  {
    id: "flux-3-image",
    name: "flux3Image.name",
    description: "flux3Image.description",
    provider: "bfl",
    capabilities: {
      // Text-to-image and editing in one model (Vercel changelog).
      attachments: true,
      imageGeneration: true,
    },
    showInUI: true,
    // No imageGenConfig: sources disagree on whether the gateway honours
    // aspectRatio/resolution for FLUX 3 (BFL takes free width/height), and the
    // gateway silently drops unknown params — same placebo risk as flux-2-max.
  },
  {
    id: "flux-3-image-klein",
    name: "flux3ImageKlein.name",
    description: "flux3ImageKlein.description",
    provider: "bfl",
    capabilities: {
      attachments: true,
      imageGeneration: true,
    },
    showInUI: true,
    // Ratio picker only, no size choice. validateImageGenSetting always fills
    // the default ratio, so an edit never follows the input's size in the app:
    // the highest cost reachable is the $0.009 size tier (probed 2026-11-20).
    // The $0.036 seen for a 3000x2000 input came from a probe without a ratio
    // and cannot happen here. The rest of the estimate is headroom.
    imageGenConfig: {
      ...THREE_RATIO_IMAGE_GEN_CONFIG,
      estimatedCostUsd: 0.012,
    },
  },
  {
    id: "flux-2-max",
    name: "flux2Max.name",
    description: "flux2Max.description",
    provider: "bfl",
    capabilities: {
      attachments: true,
      imageGeneration: true,
    },
    showInUI: true,
  },
  {
    id: "flux-kontext-max",
    name: "fluxKontextMax.name",
    description: "fluxKontextMax.description",
    provider: "bfl",
    capabilities: {
      attachments: true,
      imageGeneration: true,
    },
    showInUI: true,
    imageGenConfig: FLUX_KONTEXT_IMAGE_GEN_CONFIG,
  },
  {
    id: "recraft-v4.1-pro",
    name: "recraftV41Pro.name",
    description: "recraftV41Pro.description",
    provider: "recraft",
    capabilities: {
      attachments: true,
      imageGeneration: true,
    },
    showInUI: true,
    imageGenConfig: RECRAFT_IMAGE_GEN_CONFIG,
  },
  {
    id: "recraft-v4.1-flash",
    name: "recraftV41Flash.name",
    description: "recraftV41Flash.description",
    provider: "recraft",
    // Text-to-image only: an edit hard-errors on this id (probed 2026-11-20),
    // so attachments stay off and the image handler never tries one. aspectRatio
    // is dropped with a warning, so there is no picker either.
    capabilities: {
      imageGeneration: true,
    },
    showInUI: true,
    imageGenConfig: { estimatedCostUsd: 0.007 },
  },
  {
    id: "seedream-5.5",
    name: "seedream55.name",
    description: "seedream55.description",
    provider: "bytedance",
    capabilities: {
      attachments: true,
      imageGeneration: true,
    },
    showInUI: true,
    // The ratio picker maps to `size` in the dedicated provider (5.5 drops
    // aspectRatio with a warning). Measured maximum: $0.043, an edit at
    // 1920x1920 with a 256x256 input (probed 2026-11-20; text-to-image bills
    // $0.035 and every picker size is at least 3.69 MP). The rest is headroom
    // for larger edit inputs.
    imageGenConfig: { ...BYTEDANCE_IMAGE_GEN_CONFIG, estimatedCostUsd: 0.05 },
  },
  {
    id: "seedream-5.0-pro",
    name: "seedream50Pro.name",
    description: "seedream50Pro.description",
    provider: "bytedance",
    capabilities: {
      attachments: true,
      imageGeneration: true,
    },
    showInUI: true,
    imageGenConfig: BYTEDANCE_IMAGE_GEN_CONFIG,
  },
  {
    id: "seedream-5.0-lite",
    name: "seedream50Lite.name",
    description: "seedream50Lite.description",
    provider: "bytedance",
    capabilities: {
      attachments: true,
      imageGeneration: true,
    },
    showInUI: true,
    imageGenConfig: BYTEDANCE_IMAGE_GEN_CONFIG,
  },
  {
    id: "seedream-4.5",
    name: "seedream45.name",
    description: "seedream45.description",
    provider: "bytedance",
    capabilities: {
      attachments: true,
      imageGeneration: true,
    },
    showInUI: true,
    imageGenConfig: BYTEDANCE_IMAGE_GEN_CONFIG,
  },
  // MAI-Image 2.7: unlike 2.6, an explicit aspectRatio is honoured on both
  // generation and edits (probed 2026-11-20), so it gets a ratio picker. Costs
  // are measured maxima (a 256x256 edit, one sample): $0.0354 for 2.7 and
  // $0.0104 for Flash, with headroom for larger edit inputs added on top. The
  // 2048x2048 size is not reachable from the app.
  {
    id: "mai-image-2.7",
    name: "maiImage27.name",
    description: "maiImage27.description",
    provider: "microsoft",
    capabilities: {
      attachments: true,
      imageGeneration: true,
    },
    showInUI: true,
    imageGenConfig: {
      ...THREE_RATIO_IMAGE_GEN_CONFIG,
      estimatedCostUsd: 0.045,
    },
  },
  {
    id: "mai-image-2.7-flash",
    name: "maiImage27Flash.name",
    description: "maiImage27Flash.description",
    provider: "microsoft",
    capabilities: {
      attachments: true,
      imageGeneration: true,
    },
    showInUI: true,
    imageGenConfig: {
      ...THREE_RATIO_IMAGE_GEN_CONFIG,
      estimatedCostUsd: 0.014,
    },
  },
  // MAI-Image 2.6 / 2.6 Flash: generation plus editing from reference images
  // (Vercel changelog). No imageGenConfig: the aspect ratio is derived
  // dynamically from the prompt and inputs and output tops out near 1.5K, so a
  // ratio or quality picker could be a placebo.
  {
    id: "mai-image-2.6",
    name: "maiImage26.name",
    description: "maiImage26.description",
    provider: "microsoft",
    capabilities: {
      attachments: true,
      imageGeneration: true,
    },
    showInUI: true,
  },
  {
    id: "mai-image-2.6-flash",
    name: "maiImage26Flash.name",
    description: "maiImage26Flash.description",
    provider: "microsoft",
    capabilities: {
      attachments: true,
      imageGeneration: true,
    },
    showInUI: true,
  },
];

export const chatModelIds = chatModels.map((model) => model.id);

export const uiVisibleChatModels = chatModels.filter(
  (model) => model.showInUI !== false
);

const reasoningModelIds = new Set(
  chatModels
    .filter((model) => model.capabilities?.reasoning)
    .map((model) => model.id)
);

export const isReasoningModelId = (modelId: string) =>
  reasoningModelIds.has(modelId);

/**
 * True only when the model certainly does not reason: it is in the registry,
 * has no reasoning capability and no thinking config. An unknown id is NOT
 * certain. Used to decide whether a silent wait for the first chunk is
 * suspicious (a reasoning model may think in silence for minutes).
 */
export const isCertainlyNonReasoningModel = (modelId: string): boolean => {
  const model = getModelById(modelId);
  return (
    model !== undefined &&
    !model.capabilities?.reasoning &&
    model.thinkingConfig === undefined
  );
};

/**
 * True when this model is wrapped with `extractReasoningMiddleware({tagName:"think"})`
 * in `lib/ai/providers.ts` and therefore needs the system prompt to instruct
 * `<think></think>` tag emission. Only OpenAI models are wrapped for that.
 *
 * Exception: minimax-m3.1-flash is also wrapped in providers.ts as a no-op
 * guard (it streamed native reasoning, no tags, when probed 2026-10-29). It is
 * never told to emit `<think>` tags, so it intentionally stays false here and
 * receives `nativeReasoningPrompt`. sonar-reasoning-pro is no longer wrapped:
 * it is aliased to plain perplexity/sonar, which emits no tags.
 *
 * Native-reasoning models (Anthropic extended thinking, grok-4.x, and Gemini 3
 * with `includeThoughts`) must NOT receive that instruction — they'd echo literal
 * `<think>` tags into the visible body since no middleware strips them, and for
 * Gemini the tag path also corrupts thought signatures across multi-turn tool
 * calls (GIPITI-82).
 *
 * Keep this in sync if the wrapping rule in providers.ts ever changes.
 */
export const usesReasoningTagMiddleware = (modelId: string): boolean => {
  const model = getModelById(modelId);
  if (!model?.capabilities?.reasoning) {
    return false;
  }
  return model.provider === "openai";
};

const imageGenerationModelIds = new Set(
  chatModels
    .filter((model) => model.capabilities?.imageGeneration)
    .map((model) => model.id)
);

export const isImageGenerationModel = (modelId: string) =>
  imageGenerationModelIds.has(modelId);

/**
 * Dedicated image models only have `imageGeneration` capability
 * (no reasoning, no attachments). They use `generateImage()` + `gateway.imageModel()`
 * instead of `streamText()` + `gateway.languageModel()`.
 */
export const isDedicatedImageModel = (modelId: string): boolean => {
  const model = chatModels.find((m) => m.id === modelId);
  if (!model?.capabilities?.imageGeneration) {
    return false;
  }
  // Dedicated = image-only model, not a multimodal LLM. Multimodal image models
  // (Gemini, gpt-image-2) are distinguished by `reasoning`; keyed on that so
  // enabling `attachments` on a dedicated model doesn't reclassify it.
  return !model.capabilities.reasoning;
};

const videoGenerationModelIds = new Set(
  chatModels
    .filter((model) => model.capabilities?.videoGeneration)
    .map((model) => model.id)
);

export const isVideoGenerationModel = (modelId: string) =>
  videoGenerationModelIds.has(modelId);

type DedicatedImageModelId =
  | "grok-imagine-image"
  | "grok-imagine-image-2.0"
  | "flux-3-image"
  | "flux-3-image-klein"
  | "flux-2-max"
  | "flux-kontext-max"
  | "recraft-v4.1-pro"
  | "recraft-v4.1-flash"
  | "seedream-5.5"
  | "seedream-5.0-pro"
  | "seedream-5.0-lite"
  | "seedream-4.5"
  | "mai-image-2.6"
  | "mai-image-2.6-flash"
  | "mai-image-2.7"
  | "mai-image-2.7-flash";

// The gateway serves xAI under the canonical "spacexai" namespace; the old
// "xai/*" ids are only redirects, so ids here use "spacexai/*" (the Grok text
// and video ids moved too).
const DEDICATED_IMAGE_GATEWAY_MAP: Record<DedicatedImageModelId, string> = {
  "grok-imagine-image": "spacexai/grok-imagine-image",
  "grok-imagine-image-2.0": "spacexai/grok-imagine-image-2.0",
  "flux-3-image": "bfl/flux-3-image",
  "flux-3-image-klein": "bfl/flux-3-image-klein",
  "mai-image-2.7": "microsoft/mai-image-2.7",
  "mai-image-2.7-flash": "microsoft/mai-image-2.7-flash",
  "mai-image-2.6": "microsoft/mai-image-2.6",
  "mai-image-2.6-flash": "microsoft/mai-image-2.6-flash",
  "flux-2-max": "bfl/flux-2-max",
  "flux-kontext-max": "bfl/flux-kontext-max",
  "recraft-v4.1-pro": "recraft/recraft-v4.1-pro",
  // Served by the generic dedicated provider: recraft-client.ts hard-codes the
  // Pro gateway id, so routing Flash through it would bill Pro.
  "recraft-v4.1-flash": "recraft/recraft-v4.1-flash",
  "seedream-5.5": "bytedance/seedream-5.5",
  "seedream-5.0-pro": "bytedance/seedream-5.0-pro",
  "seedream-5.0-lite": "bytedance/seedream-5.0-lite",
  "seedream-4.5": "bytedance/seedream-4.5",
};

export const getDedicatedImageGatewayModelId = (modelId: string): string => {
  const gatewayId =
    DEDICATED_IMAGE_GATEWAY_MAP[modelId as DedicatedImageModelId];
  if (!gatewayId) {
    throw new Error(`Unknown dedicated image model: ${modelId}`);
  }
  return gatewayId;
};

type OpenAIImageModelId =
  | "gpt-image-2.6-flare"
  | "gpt-image-2.6-sunburst"
  | "gpt-image-2.5-flare"
  | "gpt-image-2.5-sunburst"
  | "gpt-image-2";

/** Gateway model ids backing the OpenAI gpt-image generation/edit flow. */
const OPENAI_IMAGE_GATEWAY_MAP: Record<OpenAIImageModelId, string> = {
  "gpt-image-2.6-flare": "openai/gpt-image-2.6-flare",
  "gpt-image-2.6-sunburst": "openai/gpt-image-2.6-sunburst",
  "gpt-image-2.5-flare": "openai/gpt-image-2.5-flare",
  "gpt-image-2.5-sunburst": "openai/gpt-image-2.5-sunburst",
  "gpt-image-2": "openai/gpt-image-2",
};

/**
 * OpenAI's gpt-image models. Unlike dedicated image models they also advertise
 * `reasoning` + `attachments` (to enable the image-edit upload flow in the UI),
 * so they need their own predicate rather than being matched by
 * `isDedicatedImageModel`. They are generated via `generateImage()` +
 * `gateway.imageModel()`, supporting both text-to-image and edit modes.
 */
export const isOpenAIImageModel = (modelId: string): boolean =>
  Object.hasOwn(OPENAI_IMAGE_GATEWAY_MAP, modelId);

export const getOpenAIImageGatewayModelId = (modelId: string): string => {
  const gatewayId = OPENAI_IMAGE_GATEWAY_MAP[modelId as OpenAIImageModelId];
  if (!gatewayId) {
    throw new Error(`Unknown OpenAI image model: ${modelId}`);
  }
  return gatewayId;
};

export const getVideoGenConfig = (modelId: string): VideoGenConfig => {
  const config = getModelById(modelId)?.videoGenConfig;
  if (!config) {
    throw new Error(`Missing video config for model: ${modelId}`);
  }
  return config;
};

/** The cost estimate of one image or video generation, when configured. */
export const getMediaCostEstimateUsd = (
  modelId: string
): number | undefined => {
  const model = getModelById(modelId);
  return (
    model?.videoGenConfig?.estimatedCostUsd ??
    model?.imageGenConfig?.estimatedCostUsd
  );
};

export const supportsAttachments = (modelId: string) => {
  const model = chatModels.find((m) => m.id === modelId);
  return model?.capabilities?.attachments ?? false;
};

/** False for models that reject PDF file parts (see `pdfInput`). */
export const supportsPdfInput = (modelId: string): boolean =>
  getModelById(modelId)?.capabilities?.pdfInput !== false;

export const supportsToolCalling = (modelId: string): boolean =>
  getModelById(modelId)?.capabilities?.toolCalling !== false;

export const isVisibleInUI = (modelId: string): boolean => {
  const model = chatModels.find((m) => m.id === modelId);
  return model?.showInUI !== false;
};

export const getModelById = (modelId: string): ChatModel | undefined => {
  return chatModels.find((m) => m.id === modelId);
};

export const supportsThinkingConfig = (modelId: string): boolean => {
  const model = getModelById(modelId);
  return model?.thinkingConfig !== undefined;
};

export const getDefaultThinkingSetting = (
  modelId: string
): ThinkingSetting | undefined => {
  const model = getModelById(modelId);
  if (!model?.thinkingConfig) {
    return;
  }

  if (model.thinkingConfig.type === "effort") {
    return { type: "effort", value: model.thinkingConfig.default };
  }
  return { type: "budget", value: model.thinkingConfig.default };
};

export const REASONING_SUMMARY = ["auto", "concise", "detailed"] as const;
export type ReasoningSummary = (typeof REASONING_SUMMARY)[number];
export const DEFAULT_REASONING_SUMMARY: ReasoningSummary = "auto";

export const openaiModelIds = [
  "gpt-6.2-sol",
  "gpt-6.2-astra",
  "gpt-6.1-terra",
  "gpt-6.1-sol",
  "gpt-6-astra",
  "gpt-6-sol",
  "gpt-6-luna",
  "gpt-5.6-sol",
  "gpt-5.6-terra",
  "gpt-5.6-luna",
  "gpt-5.5",
  "gpt-5.4-mini",
  "gpt-5.4-nano",
  "gpt-codex-5.3",
] as const;
export type OpenAIModelId = (typeof openaiModelIds)[number];

export const isOpenAIModel = (modelId: string) => {
  return openaiModelIds.includes(modelId as OpenAIModelId);
};

type OpenAIProviderOptionsInput = {
  reasoningEffort: string;
  reasoningSummary?: ReasoningSummary;
};

export const getOpenAIProviderOptions = (
  options: OpenAIProviderOptionsInput
): SharedV2ProviderOptions => {
  return {
    openai: {
      reasoningEffort: options.reasoningEffort,
      reasoningSummary: options.reasoningSummary ?? "auto",
    },
  };
};

export const googleModelIds = [
  "gemini-4-neon",
  "gemini-4-hydrogen",
  "gemini-4-carbon",
  "gemini-4-argon",
  "gemini-3.1-pro",
  "gemini-3.8-flash",
  "gemini-3.7-flash",
  "gemini-3.6-flash",
  "gemini-3.5-flash",
  "gemini-3.5-flash-lite",
] as const;
export type GoogleModelId = (typeof googleModelIds)[number];

export const isGoogleModel = (modelId: string) => {
  return googleModelIds.includes(modelId as GoogleModelId);
};

type GoogleProviderOptionsInput = {
  reasoningEffort: string;
};

export const getGoogleProviderOptions = (
  options: GoogleProviderOptionsInput
): SharedV2ProviderOptions => {
  return {
    google: {
      thinkingConfig: {
        thinkingLevel: options.reasoningEffort,
        includeThoughts: true,
      },
    },
  };
};

export const anthropicModelIds = [
  "fable-5.2",
  "fable-5.1",
  "opus-5.5",
  "opus-5",
  "opus-4.8",
  "sonnet-5.5",
  "sonnet-5",
  "sonnet-4.6",
  "haiku-5.5",
  "haiku-4.5",
] as const;
export type AnthropicModelId = (typeof anthropicModelIds)[number];

export const isAnthropicModel = (modelId: string) => {
  return anthropicModelIds.includes(modelId as AnthropicModelId);
};

type AnthropicProviderOptionsInput = {
  effort: string;
};

export const getAnthropicProviderOptions = (
  options: AnthropicProviderOptionsInput
): SharedV2ProviderOptions => {
  return {
    anthropic: {
      effort: options.effort,
    },
  };
};

export const isAutoReasoning = (thinkingSetting?: ThinkingSetting): boolean => {
  return thinkingSetting?.type === "effort" && thinkingSetting.value === "auto";
};

export const getProviderOptions = (
  modelId: string,
  thinkingSetting?: ThinkingSetting
): SharedV2ProviderOptions => {
  const base: SharedV2ProviderOptions = {
    gateway: { caching: "auto" },
  };

  const model = getModelById(modelId);
  if (!model?.provider || !model.thinkingConfig || !thinkingSetting) {
    return base;
  }

  // Auto mode: let the model decide reasoning depth by omitting effort params
  if (isAutoReasoning(thinkingSetting)) {
    if (model.provider === "google") {
      return {
        ...base,
        google: {
          thinkingConfig: { includeThoughts: true },
        },
      };
    }
    return base;
  }

  switch (model.provider) {
    case "openai": {
      if (thinkingSetting.type !== "effort") {
        return base;
      }
      return {
        ...base,
        ...getOpenAIProviderOptions({
          reasoningEffort: thinkingSetting.value,
          reasoningSummary: "auto",
        }),
      };
    }

    case "google": {
      if (thinkingSetting.type !== "effort") {
        return base;
      }

      return {
        ...base,
        ...getGoogleProviderOptions({
          reasoningEffort: thinkingSetting.value,
        }),
      };
    }

    case "anthropic": {
      if (thinkingSetting.type !== "effort") {
        return base;
      }

      return {
        ...base,
        ...getAnthropicProviderOptions({
          effort: thinkingSetting.value,
        }),
      };
    }

    default:
      return base;
  }
};

export const parseThinkingSettingFromCookie = (
  modelId: string,
  cookieValue: string | undefined
): ThinkingSetting | undefined => {
  const model = getModelById(modelId);
  if (!model?.thinkingConfig || !cookieValue) {
    return getDefaultThinkingSetting(modelId);
  }

  if (model.thinkingConfig.type === "effort") {
    if (model.thinkingConfig.values.includes(cookieValue)) {
      return { type: "effort", value: cookieValue };
    }
    return { type: "effort", value: FALLBACK_THINKING_EFFORT };
  }

  const numValue = Number.parseInt(cookieValue, 10);
  if (
    !Number.isNaN(numValue) &&
    model.thinkingConfig.presets.some((p) => p.value === numValue)
  ) {
    return { type: "budget", value: numValue };
  }
  return { type: "budget", value: model.thinkingConfig.default };
};

export const serializeThinkingSetting = (setting: ThinkingSetting): string => {
  return String(setting.value);
};

/**
 * Validates a thinking setting against the model's thinking config.
 * Returns a sanitized setting, falling back to "auto" for effort models
 * or the config default for budget models when the input is invalid.
 */
export const validateThinkingSetting = (
  modelId: string,
  thinkingSetting: ThinkingSetting | undefined
): ThinkingSetting | undefined => {
  const model = getModelById(modelId);
  if (!model?.thinkingConfig) {
    return;
  }

  const config = model.thinkingConfig;

  if (!thinkingSetting) {
    if (config.type === "effort") {
      return { type: "effort", value: FALLBACK_THINKING_EFFORT };
    }
    return { type: "budget", value: config.default };
  }

  if (config.type === "effort") {
    if (thinkingSetting.type !== "effort") {
      return { type: "effort", value: FALLBACK_THINKING_EFFORT };
    }
    if (!config.values.includes(thinkingSetting.value)) {
      return { type: "effort", value: FALLBACK_THINKING_EFFORT };
    }
    return thinkingSetting;
  }

  if (thinkingSetting.type !== "budget") {
    return { type: "budget", value: config.default };
  }
  if (!config.presets.some((p) => p.value === thinkingSetting.value)) {
    return { type: "budget", value: config.default };
  }
  return thinkingSetting;
};

// Image generation setting helpers

// A config that only carries `estimatedCostUsd` has nothing to pick, so it must
// not render an empty settings pill.
export const supportsImageGenConfig = (modelId: string): boolean => {
  const config = getModelById(modelId)?.imageGenConfig;
  return Boolean(config?.quality || config?.aspectRatio || config?.style);
};

export const getDefaultImageGenSetting = (
  modelId: string
): ImageGenSetting | undefined => {
  const model = getModelById(modelId);
  if (!model?.imageGenConfig) {
    return;
  }

  return {
    quality: model.imageGenConfig.quality?.default,
    aspectRatio: model.imageGenConfig.aspectRatio?.default,
    style: model.imageGenConfig.style?.default,
  };
};

export const parseImageGenSettingFromCookie = (
  modelId: string,
  qualityCookie: string | undefined,
  aspectCookie: string | undefined,
  styleCookie?: string | undefined
): ImageGenSetting | undefined => {
  const model = getModelById(modelId);
  if (!model?.imageGenConfig) {
    return;
  }

  const defaults = getDefaultImageGenSetting(modelId);
  const quality =
    qualityCookie &&
    model.imageGenConfig.quality?.options.some((o) => o.value === qualityCookie)
      ? qualityCookie
      : defaults?.quality;
  const aspectRatio =
    aspectCookie &&
    model.imageGenConfig.aspectRatio?.options.some(
      (o) => o.value === aspectCookie
    )
      ? aspectCookie
      : defaults?.aspectRatio;
  const style =
    styleCookie &&
    model.imageGenConfig.style?.options.some((o) => o.value === styleCookie)
      ? styleCookie
      : defaults?.style;

  return { quality, aspectRatio, style };
};

export const validateImageGenSetting = (
  modelId: string,
  setting: ImageGenSetting | undefined
): ImageGenSetting | undefined => {
  const model = getModelById(modelId);
  if (!model?.imageGenConfig) {
    return;
  }

  const defaults = getDefaultImageGenSetting(modelId);
  if (!setting) {
    return defaults;
  }

  const quality =
    setting.quality &&
    model.imageGenConfig.quality?.options.some(
      (o) => o.value === setting.quality
    )
      ? setting.quality
      : defaults?.quality;
  const aspectRatio =
    setting.aspectRatio &&
    model.imageGenConfig.aspectRatio?.options.some(
      (o) => o.value === setting.aspectRatio
    )
      ? setting.aspectRatio
      : defaults?.aspectRatio;
  const style =
    setting.style &&
    model.imageGenConfig.style?.options.some((o) => o.value === setting.style)
      ? setting.style
      : defaults?.style;

  return { quality, aspectRatio, style };
};

// Video generation setting helpers

/** Keep `value` when the section offers it; otherwise fall back. */
const pickVideoOption = (
  section: VideoGenOptionSection | undefined,
  value: string | undefined,
  fallback: string | undefined
): string | undefined => {
  if (value && section?.options.some((option) => option.value === value)) {
    return value;
  }
  return fallback;
};

/** True when the model exposes at least one user-facing video section. */
export const supportsVideoGenConfig = (modelId: string): boolean => {
  const config = getModelById(modelId)?.videoGenConfig;
  return Boolean(
    config &&
      (config.aspectRatio ||
        config.duration ||
        config.resolution ||
        config.mode)
  );
};

export const getDefaultVideoGenSetting = (
  modelId: string
): VideoGenSetting | undefined => {
  const config = getModelById(modelId)?.videoGenConfig;
  if (!supportsVideoGenConfig(modelId) || !config) {
    return;
  }

  return {
    aspectRatio: config.aspectRatio?.default,
    duration: config.duration?.default,
    resolution: config.resolution?.default,
    mode: config.mode?.default,
  };
};

export const parseVideoGenSettingFromCookie = (
  modelId: string,
  cookieValues: VideoGenSetting
): VideoGenSetting | undefined => {
  return validateVideoGenSetting(modelId, cookieValues);
};

export const validateVideoGenSetting = (
  modelId: string,
  setting: VideoGenSetting | undefined
): VideoGenSetting | undefined => {
  const config = getModelById(modelId)?.videoGenConfig;
  if (!supportsVideoGenConfig(modelId) || !config) {
    return;
  }

  const defaults = getDefaultVideoGenSetting(modelId);
  const validated: VideoGenSetting = {
    aspectRatio: pickVideoOption(
      config.aspectRatio,
      setting?.aspectRatio,
      defaults?.aspectRatio
    ),
    duration: pickVideoOption(
      config.duration,
      setting?.duration,
      defaults?.duration
    ),
    resolution: pickVideoOption(
      config.resolution,
      setting?.resolution,
      defaults?.resolution
    ),
    mode: pickVideoOption(config.mode, setting?.mode, defaults?.mode),
  };

  // Veo constraint: 1080p output requires an 8-second clip.
  if (
    validated.resolution === "1080p" &&
    config.gatewayModelId.startsWith("google/veo") &&
    config.duration
  ) {
    validated.duration = "8";
  }

  return validated;
};
