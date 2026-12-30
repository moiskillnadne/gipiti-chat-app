import type { GoogleGenerativeAIProviderOptions } from "@ai-sdk/google";
import type { SharedV2ProviderOptions } from "@ai-sdk/provider";

import { MAX_SOURCE_IMAGES } from "@/lib/ai/chat-images";
import { NO_PROMPT_TRAINING_OPTIONS } from "@/lib/ai/no-prompt-training";
import { hasClaudeThoughtTitles } from "./claude-thought-titles";

export const DEFAULT_CHAT_MODEL: string = "sonnet-5.5";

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
   * Provider USD cost of the most expensive generation the app's options can
   * reach, measured through the gateway, plus headroom. Sets the minimum
   * balance for a turn (one number per model); without it the per-mode floor in
   * lib/billing/constants.ts applies.
   */
  estimatedCostUsd?: number;
  /**
   * How many photos the model takes from one message in image mode; unset
   * means `MAX_SOURCE_IMAGES`. Read it through `getMaxSourceImages`. Check it
   * for a new model: send 4 photos of 4 people and see all four in the picture
   * (measured so on 2026-12-30).
   */
  maxSourceImages?: number;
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

/**
 * How the clip is requested. "video-model" (default): `gateway.videoModel` and
 * `generateVideo`. "language-model": a chat model that returns the clip as a
 * file part of its answer (Gemini Omni); it is not a `GATEWAY_MODEL_IDS` entry.
 */
export type VideoTransport = "video-model" | "language-model";

export type VideoGenConfig = {
  gatewayModelId: string;
  /** Default "video-model". */
  transport?: VideoTransport;
  /** Fallback clip length when the model has no duration section/setting. */
  durationSeconds: number;
  imageInput: VideoImageInput;
  aspectRatio?: VideoGenOptionSection;
  /** Muse Video reframes a seed image to 16:9 unless told a ratio (probed). */
  isAspectRatioSentWithImage?: boolean;
  /** Clip length choices; values are seconds as strings ("5", "10"). */
  duration?: VideoGenOptionSection;
  /** Output resolution tokens ("480p" | "720p" | "1080p"). */
  resolution?: VideoGenOptionSection;
  /** Kling render mode ("std" | "pro") — its quality knob. */
  mode?: VideoGenOptionSection;
  /**
   * A resolution token the handler always sends, on text-to-video and
   * image-to-video, with no picker. HappyWan renders 1080p at $0.20/s unless
   * told "480P" ($0.05/s), so the app pins the cheap tier.
   */
  fixedResolution?: string;
  /**
   * Resolution picker value -> the token sent to the gateway, for a model that
   * does not take the picker value itself. A model with this map always sends a
   * token (the default option's when there is no setting).
   */
  resolutionTokens?: Record<string, string>;
  /**
   * Provider USD per second of clip: one rate, or a rate per resolution picker
   * value. The balance gate then prices the turn's own settings instead of the
   * model's worst case (`estimatedCostUsd`).
   */
  usdPerSecond?: number | Record<string, number>;
  /**
   * Provider USD cost of the most expensive clip the app's options can reach
   * (the longest duration, the highest resolution offered), measured through
   * the gateway, plus headroom. Sets the minimum balance for a turn; without it,
   * and without `usdPerSecond`, the per-mode floor in lib/billing/constants.ts
   * applies.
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

// Recraft V4.1 Pro and Muse Image 2.0. The ratios are sent as exact sizes
// (table in `fixed-image-sizes.ts`): the gateway drops `aspectRatio` for both.
const SEVEN_RATIO_IMAGE_GEN_CONFIG: ImageGenConfig = {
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

// Kling 4.5 preview (probed 2026-12-22): one model for text and image input. It
// has no render mode, only a resolution. "480p" and "1080p" are not accepted as
// tokens and the default 1080p is then rendered and billed, so pixel sizes are
// sent: "854x480" selects the 480p tier for every ratio. "1920x1080" was not
// probed; unmapped, it gives the default, which is 1080p too.
const KLING45_VIDEO_GEN_SECTIONS = {
  aspectRatio: KLING_VIDEO_GEN_SECTIONS.aspectRatio,
  duration: KLING_VIDEO_GEN_SECTIONS.duration,
  resolution: {
    options: [
      { value: "480p", labelKey: "res480" },
      { value: "1080p", labelKey: "res1080" },
    ],
    default: "480p",
  },
  resolutionTokens: { "480p": "854x480", "1080p": "1920x1080" },
} satisfies Partial<VideoGenConfig>;

// Seedance and Muse Video: 6 ratios, 5s/10s, no resolution picker. Seedance 2.x
// stays on the provider default (720p) unless the model pins it — the gateway
// documents pixel-dim values that clash with portrait ratios.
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
// 5-20s, hd/fhd. Resolution is not exposed: a picker reaches the gateway only
// with `resolutionTokens`, and no token has been probed for this model.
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

// FLUX 3.1 Video (probed 2026-12-11): 16:9 and 9:16 only, 5 s and 10 s. With no
// resolution the clip is 1280x704 (704x1280) at $0.06/s; "fhd" is 1920x1088 at
// $0.11/s and is not offered. Audio is always on (generateAudio:false is ignored
// with a warning), so there is no toggle. 20 s was not probed.
const FLUX31_VIDEO_GEN_SECTIONS = {
  aspectRatio: {
    options: [VIDEO_ASPECT_OPTIONS["16:9"], VIDEO_ASPECT_OPTIONS["9:16"]],
    default: "16:9",
  },
  duration: {
    options: [5, 10].map(videoDurationOption),
    default: "5",
  },
} satisfies Partial<VideoGenConfig>;

// HappyWan and HappyWan Prime (probed 2026-12-11): 16:9 and 9:16, 5 s and 10 s,
// always at 480P (see `fixedResolution`), so no resolution picker. 15 s and 20 s
// ran too but are not offered: a 10 s clip on HappyWan took 163 s of the 800 s
// route budget, 20 s took 264 s and the timing is noisy (one 288 s outlier).
const HAPPYWAN_VIDEO_GEN_SECTIONS = {
  ...FLUX31_VIDEO_GEN_SECTIONS,
} satisfies Partial<VideoGenConfig>;

// Gemini Omni 1.2 Flash returns the clip from a language model. The prompt, not
// an option, sets the length and shape ("a 4 second video", "vertical 9:16"),
// so the handler writes both into the prompt. 1280x720 or 720x1280, with audio.
const OMNI_VIDEO_GEN_SECTIONS = {
  aspectRatio: {
    options: [VIDEO_ASPECT_OPTIONS["16:9"], VIDEO_ASPECT_OPTIONS["9:16"]],
    default: "16:9",
  },
  duration: {
    options: [4, 8].map(videoDurationOption),
    default: "8",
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
// unverified. Resolution is not exposed: a picker would need verified tokens in
// `resolutionTokens`.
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
// "none" option would be a placebo picker. For GPT-6.3 Astra the gateway rejects
// `none` with a 400 (probe 2026-12-13), so the picker must not offer it either.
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
    id: "gpt-6.3-astra",
    name: "gpt63Astra.name",
    description: "gpt63Astra.description",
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
    id: "gemini-helium",
    name: "geminiHelium.name",
    description: "geminiHelium.description",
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
    id: "nano-banana-3",
    name: "nanoBanana3.name",
    description: "nanoBanana3.description",
    provider: "google",
    // Served as a language model, like nano-banana-2.1: `reasoning` is what
    // routes it to the multimodal image provider.
    capabilities: {
      reasoning: true,
      attachments: true,
      imageGeneration: true,
    },
    showInUI: true,
    // No mediaResolution: this model answers 400 "invalid google provider
    // options" to it (probed 2026-12-11), unlike nano-banana-2.1. No thinking
    // level is pinned either; the model picks its own. imageSize 512 is a
    // placebo (a 1K image billed as 1K), so the picker offers 1K, 2K and 4K.
    providerOptions: {
      google: {
        imageConfig: {
          imageSize: "2K",
          aspectRatio: "16:9",
        },
      } satisfies GoogleGenerativeAIProviderOptions,
    },
    // Measured maximum: $0.1194 for a 4K image at the default thinking level,
    // and thinking "high" adds about $0.02 at 1K; 4K with high thinking was not
    // measured (extrapolated at or below $0.15). The rest is headroom.
    imageGenConfig: { ...GOOGLE_IMAGE_GEN_CONFIG, estimatedCostUsd: 0.17 },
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
    id: "opus-5.6",
    name: "opus56.name",
    description: "opus56.description",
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
    id: "sonnet-5.6",
    name: "sonnet56.name",
    description: "sonnet56.description",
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
    id: "deepseek-v4.1-flash-1214",
    name: "deepseekV41Flash1214.name",
    description: "deepseekV41Flash1214.description",
    provider: "deepseek",
    capabilities: {
      reasoning: true,
      // Images only: most providers reject PDF parts and two drop them without
      // an error, so whether the model sees a PDF depends on routing (probed
      // per provider 2026-12-22).
      attachments: true,
      pdfInput: false,
    },
    showInUI: true,
  },
  {
    id: "deepseek-v4.1-flash-1017",
    name: "deepseekV41Flash1017.name",
    description: "deepseekV41Flash1017.description",
    provider: "deepseek",
    capabilities: {
      reasoning: true,
      // Images and PDF: providers without PDF support answer with an error, so
      // the gateway falls back to one that reads it (probed 2026-12-22).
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
    id: "qwen4-35b-a3b",
    name: "qwen435bA3b.name",
    description: "qwen435bA3b.description",
    provider: "alibaba",
    capabilities: {
      reasoning: true,
      attachments: true,
      // Images only: a PDF part is a hard 400 "Only image and video file parts
      // are supported" (probed 2026-12-11). Reasoning is on by default and the
      // top-level reasoningEffort does nothing, so there is no picker; the real
      // on/off switch (providerOptions.alibaba.enableThinking) is not wired.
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
    id: "muse-ember-1.1",
    name: "museEmber11.name",
    description: "museEmber11.description",
    provider: "meta",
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
    id: "muse-glimmer-1.5",
    name: "museGlimmer15.name",
    description: "museGlimmer15.description",
    provider: "meta",
    capabilities: {
      reasoning: true,
      attachments: true,
      // Its only provider (DeepInfra) answers 400 to a PDF sent by URL, which
      // is how the chat sends it (inline bytes do work).
      pdfInput: false,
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
    id: "mistral-5-flash",
    name: "mistral5Flash.name",
    description: "mistral5Flash.description",
    provider: "mistral",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
    // No picker: getProviderOptions sends settings only for openai, google and
    // anthropic, and effort levels were not probed for Mistral.
  },
  {
    id: "mistral-5-nano",
    name: "mistral5Nano.name",
    description: "mistral5Nano.description",
    provider: "mistral",
    capabilities: {
      reasoning: true,
      attachments: true,
    },
    showInUI: true,
    // No picker: getProviderOptions sends settings only for openai, google and
    // anthropic, and effort levels were not probed for Mistral.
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
    id: "glm-5.4",
    name: "glm54.name",
    description: "glm54.description",
    provider: "zai",
    capabilities: {
      // Always reasons: no effort value changes the reasoning (probed
      // 2026-12-11, all seven accepted, none consistent), so no picker. Reads
      // images and PDFs, unlike GLM-5.3.
      reasoning: true,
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
    id: "minimax-m4",
    name: "minimaxM4.name",
    description: "minimaxM4.description",
    provider: "minimax",
    capabilities: {
      // Reasoning cannot be turned off (thinking "disabled" is a 400) and no
      // effort value changes it, so no picker. Native reasoning parts, no
      // <think> tags, so no middleware. Reads images and PDFs (a one-line PDF
      // costs about 2.9k input tokens). The stream also carries `custom`
      // parts; adaptUiChunksForClients drops them.
      reasoning: true,
      attachments: true,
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
    id: "kling-4.5",
    name: "kling45.name",
    description: "kling45.description",
    provider: "klingai",
    capabilities: {
      videoGeneration: true,
      attachments: true,
    },
    showInUI: true,
    videoGenConfig: {
      gatewayModelId: "klingai/kling-4.5-preview",
      durationSeconds: 5,
      imageInput: "optional",
      // Probed: $0.066/s at 480p, $0.246/s at 1080p.
      usdPerSecond: { "480p": 0.066, "1080p": 0.246 },
      ...KLING45_VIDEO_GEN_SECTIONS,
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
    id: "seedance-2.6-flash",
    name: "seedance26Flash.name",
    description: "seedance26Flash.description",
    provider: "bytedance",
    capabilities: {
      videoGeneration: true,
      attachments: true,
    },
    showInUI: true,
    videoGenConfig: {
      gatewayModelId: "bytedance/seedance-2.6-flash",
      durationSeconds: 5,
      imageInput: "optional",
      // Pinned so that a new gateway default cannot move the clip to a dearer
      // tier. Probed at 720p: $0.082/s.
      fixedResolution: "720p",
      usdPerSecond: 0.082,
      ...SEEDANCE_VIDEO_GEN_SECTIONS,
    },
  },
  {
    id: "seedance-2.6",
    name: "seedance26.name",
    description: "seedance26.description",
    provider: "bytedance",
    capabilities: {
      videoGeneration: true,
      attachments: true,
    },
    showInUI: true,
    videoGenConfig: {
      gatewayModelId: "bytedance/seedance-2.6",
      durationSeconds: 5,
      imageInput: "optional",
      // Pinned: 1080p would cost more than twice as much. Probed at 720p:
      // $0.254/s.
      fixedResolution: "720p",
      usdPerSecond: 0.254,
      ...SEEDANCE_VIDEO_GEN_SECTIONS,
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
    id: "muse-video-2.0",
    name: "museVideo20.name",
    description: "museVideo20.description",
    provider: "meta",
    capabilities: {
      videoGeneration: true,
      attachments: true,
    },
    showInUI: true,
    videoGenConfig: {
      gatewayModelId: "meta/muse-video-2.0",
      durationSeconds: 5,
      imageInput: "optional",
      // Probed: 720p only, $0.08/s, no resolution to send.
      isAspectRatioSentWithImage: true,
      usdPerSecond: 0.08,
      ...SEEDANCE_VIDEO_GEN_SECTIONS,
    },
  },
  {
    id: "gemini-omni-1.2-flash",
    name: "geminiOmni12Flash.name",
    description: "geminiOmni12Flash.description",
    provider: "google",
    // A language model that answers with a video file (probed 2026-12-11), so
    // it is not in GATEWAY_MODEL_IDS or myProvider: the video handler calls
    // gateway.languageModel itself. No reasoning or image-generation flag, so
    // nothing routes it to the text or image handlers.
    capabilities: {
      videoGeneration: true,
      attachments: true,
    },
    showInUI: true,
    videoGenConfig: {
      gatewayModelId: "google/gemini-omni-1.2-flash",
      transport: "language-model",
      // Used only when the setting is missing; the default option is also 8.
      durationSeconds: 8,
      // Image-to-video probed OK: an image part on the user turn animates it.
      imageInput: "optional",
      // Billed per output token (about 5.8k per second of video) and
      // maxOutputTokens is ignored for video output, so nothing caps a clip.
      // Measured: 4 s $0.283, 8 s $0.563, no length 10 s $0.701, and a run that
      // ignored the asked length 15 s $1.05 (the worst seen). The true ceiling
      // is unknown; 1.5 is that worst case plus headroom.
      estimatedCostUsd: 1.5,
      ...OMNI_VIDEO_GEN_SECTIONS,
    },
  },
  {
    id: "flux-3.1-video",
    name: "flux31Video.name",
    description: "flux31Video.description",
    provider: "bfl",
    capabilities: {
      videoGeneration: true,
      attachments: true,
    },
    showInUI: true,
    videoGenConfig: {
      gatewayModelId: "bfl/flux-3.1-video",
      durationSeconds: 5,
      // Image-to-video probed OK through prompt.image (first frame matches the
      // source); the clip keeps the image's shape and costs the same as
      // text-to-video. No resolution is sent: the default is $0.06/s.
      imageInput: "optional",
      // Measured maximum offered: a 10 s clip at the default tier, $0.60. The
      // rest is headroom. Image-to-video with a 2560x1408 input still renders
      // 1280x704 at $0.06/s (probed).
      estimatedCostUsd: 0.8,
      ...FLUX31_VIDEO_GEN_SECTIONS,
    },
  },
  {
    id: "happywan-prime",
    name: "happywanPrime.name",
    description: "happywanPrime.description",
    provider: "alibaba",
    capabilities: {
      videoGeneration: true,
      attachments: true,
    },
    showInUI: true,
    videoGenConfig: {
      gatewayModelId: "alibaba/happywan-prime",
      durationSeconds: 5,
      fixedResolution: "480P",
      imageInput: "optional",
      // Measured maximum offered: a 10 s clip at 480P, $0.68 ($0.068/s); about
      // 70 s of wall time. The rest is headroom.
      estimatedCostUsd: 0.9,
      ...HAPPYWAN_VIDEO_GEN_SECTIONS,
    },
  },
  {
    id: "happywan",
    name: "happywan.name",
    description: "happywan.description",
    provider: "alibaba",
    capabilities: {
      videoGeneration: true,
      attachments: true,
    },
    showInUI: true,
    videoGenConfig: {
      gatewayModelId: "alibaba/happywan",
      durationSeconds: 5,
      fixedResolution: "480P",
      imageInput: "optional",
      // Measured maximum offered: a 10 s clip at 480P, $0.50 ($0.05/s); about
      // 165 s of wall time (one outlier at 288 s). Without the 480P token the
      // gateway renders 1080p at $0.20/s. The rest is headroom.
      estimatedCostUsd: 0.7,
      ...HAPPYWAN_VIDEO_GEN_SECTIONS,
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
    id: "flux-3.1-image",
    name: "flux31Image.name",
    description: "flux31Image.description",
    provider: "bfl",
    capabilities: {
      // Edit probed OK with one and two reference images.
      attachments: true,
      imageGeneration: true,
    },
    showInUI: true,
    // The picker maps to a fixed `size` (about 1 MP, $0.015) in the dedicated
    // provider; see image/fixed-image-sizes.ts. A call with no size, or with
    // only aspectRatio, is billed at the $0.14 top tier whatever it renders.
    // Measured maximum: $0.015 for every size the app sends, on generation and
    // on edits; the estimate is headroom for a price change.
    imageGenConfig: {
      ...THREE_RATIO_IMAGE_GEN_CONFIG,
      estimatedCostUsd: 0.03,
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
    id: "minimax-h3-image",
    name: "minimaxH3Image.name",
    description: "minimaxH3Image.description",
    provider: "minimax",
    capabilities: {
      // Edit probed OK with one and two reference images.
      attachments: true,
      imageGeneration: true,
    },
    showInUI: true,
    // Token priced (cost follows the pixels and the reference images). The
    // picker maps to a fixed `size` of about 2 MP in the dedicated provider
    // (image/fixed-image-sizes.ts): the default render is 16 MP and an edit with
    // no size returns 4096x4096 at $0.073. Measured at those sizes: $0.020 to
    // $0.023 for generation, $0.025 to $0.028 for edits with one or two
    // references. The estimate assumes a normal-size reference photo; a 20+ MP
    // photo adds about $0.05 of input tokens.
    imageGenConfig: {
      ...THREE_RATIO_IMAGE_GEN_CONFIG,
      estimatedCostUsd: 0.05,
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
    // Takes several files but draws only the last one and invents the rest.
    imageGenConfig: { ...FLUX_KONTEXT_IMAGE_GEN_CONFIG, maxSourceImages: 1 },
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
    // Every edit is a 400 through the gateway: it draws from the text only.
    imageGenConfig: { ...SEVEN_RATIO_IMAGE_GEN_CONFIG, maxSourceImages: 0 },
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
    id: "recraft-v4.1-flash-v2",
    name: "recraftV41FlashV2.name",
    description: "recraftV41FlashV2.description",
    provider: "recraft",
    // Text-to-image only: an edit is a hard 400 (probed 2026-12-11), so
    // attachments stay off. aspectRatio is dropped with a warning (the model
    // takes `size`), so there is no picker; the model picks the proportions
    // itself (probes gave 1344x768, 1024x1024 and 896x1216) at a flat $0.007.
    capabilities: {
      imageGeneration: true,
    },
    showInUI: true,
    imageGenConfig: { estimatedCostUsd: 0.01 },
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
  {
    id: "muse-image-2.0",
    name: "museImage20.name",
    description: "museImage20.description",
    provider: "meta",
    capabilities: {
      attachments: true,
      imageGeneration: true,
    },
    showInUI: true,
    // Probed: a flat $0.01 per image at every size and for edits. The rest of
    // the estimate is headroom.
    imageGenConfig: {
      ...SEVEN_RATIO_IMAGE_GEN_CONFIG,
      estimatedCostUsd: 0.015,
    },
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
  | "flux-3.1-image"
  | "minimax-h3-image"
  | "flux-2-max"
  | "flux-kontext-max"
  | "recraft-v4.1-pro"
  | "recraft-v4.1-flash"
  | "recraft-v4.1-flash-v2"
  | "seedream-5.5"
  | "seedream-5.0-pro"
  | "seedream-5.0-lite"
  | "seedream-4.5"
  | "mai-image-2.6"
  | "mai-image-2.6-flash"
  | "mai-image-2.7"
  | "mai-image-2.7-flash"
  | "muse-image-2.0";

// The gateway serves xAI under the canonical "spacexai" namespace; the old
// "xai/*" ids are only redirects, so ids here use "spacexai/*" (the Grok text
// and video ids moved too).
const DEDICATED_IMAGE_GATEWAY_MAP: Record<DedicatedImageModelId, string> = {
  "grok-imagine-image": "spacexai/grok-imagine-image",
  "grok-imagine-image-2.0": "spacexai/grok-imagine-image-2.0",
  "flux-3-image": "bfl/flux-3-image",
  "flux-3-image-klein": "bfl/flux-3-image-klein",
  "flux-3.1-image": "bfl/flux-3.1-image",
  "minimax-h3-image": "minimax/minimax-h3-image",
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
  "recraft-v4.1-flash-v2": "recraft/recraft-v4.1-flash-v2",
  "seedream-5.5": "bytedance/seedream-5.5",
  "seedream-5.0-pro": "bytedance/seedream-5.0-pro",
  "seedream-5.0-lite": "bytedance/seedream-5.0-lite",
  "seedream-4.5": "bytedance/seedream-4.5",
  "muse-image-2.0": "meta/muse-image-2.0",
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

// Applied to a per-second estimate, for a clip that runs or bills a bit over.
const VIDEO_ESTIMATE_HEADROOM_FACTOR = 1.15;

/** The provider USD of a clip with these settings, for a per-second model. */
const estimateClipCostUsd = (
  config: VideoGenConfig,
  setting: VideoGenSetting | undefined
): number | undefined => {
  const { usdPerSecond } = config;
  if (usdPerSecond === undefined) {
    return;
  }

  const resolution = setting?.resolution ?? config.resolution?.default ?? "";
  const rate =
    typeof usdPerSecond === "number" ? usdPerSecond : usdPerSecond[resolution];
  const duration = setting?.duration ?? config.duration?.default;
  const seconds = duration
    ? Number.parseInt(duration, 10)
    : config.durationSeconds;

  return rate * seconds * VIDEO_ESTIMATE_HEADROOM_FACTOR;
};

/**
 * The cost estimate of one image or video generation, when configured. A video
 * model with `usdPerSecond` is priced by the turn's validated `videoSetting`
 * (its defaults when missing); any other model has one worst-case number.
 */
export const getMediaCostEstimateUsd = (
  modelId: string,
  videoSetting?: VideoGenSetting
): number | undefined => {
  const model = getModelById(modelId);
  const clipCostUsd = model?.videoGenConfig
    ? estimateClipCostUsd(model.videoGenConfig, videoSetting)
    : undefined;
  if (clipCostUsd !== undefined) {
    return clipCostUsd;
  }
  return (
    model?.videoGenConfig?.estimatedCostUsd ??
    model?.imageGenConfig?.estimatedCostUsd
  );
};

export const supportsAttachments = (modelId: string) => {
  const model = chatModels.find((m) => m.id === modelId);
  return model?.capabilities?.attachments ?? false;
};

/** Photos an image model takes in image mode; 0: it draws from the text only. */
export const getMaxSourceImages = (modelId: string): number => {
  if (!supportsAttachments(modelId)) {
    return 0;
  }
  return (
    getModelById(modelId)?.imageGenConfig?.maxSourceImages ?? MAX_SOURCE_IMAGES
  );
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
  "gpt-6.3-astra",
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
  /** Left out when the user chose no effort: the model then picks its own. */
  reasoningEffort?: string;
  reasoningSummary?: ReasoningSummary;
};

export const getOpenAIProviderOptions = (
  options: OpenAIProviderOptionsInput
): SharedV2ProviderOptions => {
  return {
    openai: {
      ...(options.reasoningEffort && {
        reasoningEffort: options.reasoningEffort,
      }),
      reasoningSummary: options.reasoningSummary ?? "auto",
    },
  };
};

export const googleModelIds = [
  "gemini-4-neon",
  "gemini-helium",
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
  "opus-5.6",
  "opus-5.5",
  "opus-5",
  "opus-4.8",
  "sonnet-5.6",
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
    gateway: { caching: "auto", ...NO_PROMPT_TRAINING_OPTIONS },
  };

  const model = getModelById(modelId);

  // OpenAI shows reasoning only as summaries, so they are asked for always,
  // with or without an explicit effort.
  if (model?.provider === "openai" && model.capabilities?.reasoning) {
    const hasExplicitEffort =
      model.thinkingConfig !== undefined &&
      thinkingSetting?.type === "effort" &&
      !isAutoReasoning(thinkingSetting);

    return {
      ...base,
      ...getOpenAIProviderOptions({
        reasoningEffort: hasExplicitEffort ? thinkingSetting.value : undefined,
      }),
    };
  }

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

/** The beta that `display: "titles"` needs; without it the request is a 400. */
export const CLAUDE_THOUGHT_TITLES_BETA = "thinking-display-titles-2026-12-01";

export type ChatRequestOptions = {
  providerOptions: SharedV2ProviderOptions;
  /** Left out, not empty, when there is nothing to add. */
  headers?: Record<string, string>;
};

/**
 * The provider options and headers of one chat turn, for `streamText`. Claude's
 * thought titles need both a thinking option and a beta header, so the two are
 * added here together or not at all.
 */
export const getChatRequestOptions = (
  modelId: string,
  thinkingSetting: ThinkingSetting | undefined,
  { isThoughtTitlesEnabled }: { isThoughtTitlesEnabled: boolean }
): ChatRequestOptions => {
  const providerOptions = getProviderOptions(modelId, thinkingSetting);

  if (!(isThoughtTitlesEnabled && hasClaudeThoughtTitles(modelId))) {
    return { providerOptions };
  }

  return {
    providerOptions: {
      ...providerOptions,
      anthropic: {
        ...providerOptions.anthropic,
        thinking: { type: "adaptive", display: "titles" },
      },
    },
    headers: { "anthropic-beta": CLAUDE_THOUGHT_TITLES_BETA },
  };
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
