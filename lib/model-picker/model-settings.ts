import type {
  ImageGenOption,
  ImageGenSetting,
  ThinkingSetting,
  VideoGenSetting,
} from "@/lib/ai/models";
import {
  getDefaultImageGenSetting,
  getDefaultThinkingSetting,
  getDefaultVideoGenSetting,
  getModelById,
  supportsImageGenConfig,
  supportsVideoGenConfig,
} from "@/lib/ai/models";

export type ThinkingLevel = "auto" | "quick" | "standard" | "extended";
export type ThinkingOption = {
  level: ThinkingLevel;
  setting: ThinkingSetting;
};

/** Level bars shown on the button: auto 0, quick 1, standard 2, extended 3. */
export const THINKING_LEVEL_BARS: Readonly<
  Record<ThinkingLevel, 0 | 1 | 2 | 3>
> = {
  auto: 0,
  quick: 1,
  standard: 2,
  extended: 3,
};

export type MediaSettingKey =
  | "aspectRatio"
  | "quality"
  | "duration"
  | "resolution"
  | "mode";

export type MediaSettingSection = {
  key: MediaSettingKey;
  options: readonly ImageGenOption[];
  /** The current value, or the model's default when nothing is set. */
  value: string | undefined;
  defaultValue: string;
  /** One option only: shown, not changeable. */
  isLocked: boolean;
};

/** What the model button shows after the name. */
export type ModelButtonDetail =
  | { kind: "level"; level: ThinkingLevel; isDefault: boolean }
  | {
      kind: "media";
      values: { key: MediaSettingKey; value: string }[];
      isDefault: boolean;
    }
  | null;

/** Budget presets take the levels by position; extra ones stay "extended". */
const LEVELS_BY_POSITION: readonly ThinkingLevel[] = [
  "auto",
  "quick",
  "standard",
  "extended",
];

/** The effort values that stand for a level; the first one the model has wins. */
const EFFORT_VALUES_BY_LEVEL: Readonly<
  Record<ThinkingLevel, readonly string[]>
> = {
  auto: ["auto"],
  quick: ["low", "none"],
  standard: ["medium"],
  extended: ["high"],
};

/** The settings a media model's button names, beside the model name. */
const BUTTON_KEYS: Readonly<
  Record<"image" | "video", readonly MediaSettingKey[]>
> = {
  image: ["aspectRatio", "quality"],
  video: ["aspectRatio", "duration"],
};

/** The levels the model offers, in order; empty for a model without thinking levels. */
export function getThinkingOptions(modelId: string): ThinkingOption[] {
  const config = getModelById(modelId)?.thinkingConfig;
  if (!config) {
    return [];
  }

  if (config.type === "budget") {
    return config.presets.map(
      (preset, index): ThinkingOption => ({
        level:
          LEVELS_BY_POSITION[Math.min(index, LEVELS_BY_POSITION.length - 1)],
        setting: { type: "budget", value: preset.value },
      })
    );
  }

  return LEVELS_BY_POSITION.flatMap((level): ThinkingOption[] => {
    const value = EFFORT_VALUES_BY_LEVEL[level].find((candidate) =>
      config.values.includes(candidate)
    );
    return value === undefined
      ? []
      : [{ level, setting: { type: "effort", value } }];
  });
}

/**
 * The level of a stored setting. No setting: the model's default. null when the
 * setting matches no offered level, or the model has none.
 */
export function getThinkingLevel(
  modelId: string,
  setting: ThinkingSetting | undefined
): ThinkingLevel | null {
  const effectiveSetting = setting ?? getDefaultThinkingSetting(modelId);
  if (!effectiveSetting) {
    return null;
  }

  const matchingOption = getThinkingOptions(modelId).find(
    (option) =>
      option.setting.type === effectiveSetting.type &&
      option.setting.value === effectiveSetting.value
  );
  return matchingOption?.level ?? null;
}

type SectionSource = {
  key: MediaSettingKey;
  config: { options: readonly ImageGenOption[]; default: string } | undefined;
  value: string | undefined;
};

function buildSections(
  sources: readonly SectionSource[]
): MediaSettingSection[] {
  return sources.flatMap(({ key, config, value }): MediaSettingSection[] =>
    config
      ? [
          {
            key,
            options: config.options,
            value,
            defaultValue: config.default,
            isLocked: config.options.length === 1,
          },
        ]
      : []
  );
}

/**
 * Image: aspectRatio, quality. Video: aspectRatio, duration, resolution, mode.
 * In that order, only the ones the model has. Empty for a text model.
 */
export function getMediaSettingSections(args: {
  modelId: string;
  imageGenSetting: ImageGenSetting | undefined;
  videoGenSetting: VideoGenSetting | undefined;
}): MediaSettingSection[] {
  const model = getModelById(args.modelId);

  if (supportsImageGenConfig(args.modelId) && model?.imageGenConfig) {
    const config = model.imageGenConfig;
    const setting =
      args.imageGenSetting ?? getDefaultImageGenSetting(args.modelId);
    return buildSections([
      {
        key: "aspectRatio",
        config: config.aspectRatio,
        value: setting?.aspectRatio,
      },
      { key: "quality", config: config.quality, value: setting?.quality },
    ]);
  }

  if (supportsVideoGenConfig(args.modelId) && model?.videoGenConfig) {
    const config = model.videoGenConfig;
    const setting =
      args.videoGenSetting ?? getDefaultVideoGenSetting(args.modelId);
    return buildSections([
      {
        key: "aspectRatio",
        config: config.aspectRatio,
        value: setting?.aspectRatio,
      },
      { key: "duration", config: config.duration, value: setting?.duration },
      {
        key: "resolution",
        config: config.resolution,
        value: setting?.resolution,
      },
      { key: "mode", config: config.mode, value: setting?.mode },
    ]);
  }

  return [];
}

export type MediaSettingUpdate =
  | { kind: "image"; setting: ImageGenSetting }
  | { kind: "video"; setting: VideoGenSetting }
  | null;

/**
 * The media setting after one value was picked: the rest stays as chosen, or as
 * the model's defaults when nothing was. null for a model without settings.
 */
export function mergeMediaSetting(args: {
  modelId: string;
  imageGenSetting: ImageGenSetting | undefined;
  videoGenSetting: VideoGenSetting | undefined;
  key: MediaSettingKey;
  value: string;
}): MediaSettingUpdate {
  const change = { [args.key]: args.value };

  if (supportsImageGenConfig(args.modelId)) {
    const setting =
      args.imageGenSetting ?? getDefaultImageGenSetting(args.modelId);
    return {
      kind: "image",
      setting: { ...setting, ...change } as ImageGenSetting,
    };
  }

  if (supportsVideoGenConfig(args.modelId)) {
    const setting =
      args.videoGenSetting ?? getDefaultVideoGenSetting(args.modelId);
    return {
      kind: "video",
      setting: { ...setting, ...change } as VideoGenSetting,
    };
  }

  return null;
}

/**
 * Text: the thinking level. Image: aspectRatio, quality. Video: aspectRatio,
 * duration. null when the model has nothing to show. A media model is not
 * default when any of its sections differs, also one the button does not name.
 */
export function getModelButtonDetail(args: {
  modelId: string;
  thinkingSetting: ThinkingSetting | undefined;
  imageGenSetting: ImageGenSetting | undefined;
  videoGenSetting: VideoGenSetting | undefined;
}): ModelButtonDetail {
  const sections = getMediaSettingSections(args);

  if (sections.length === 0) {
    const level = getThinkingLevel(args.modelId, args.thinkingSetting);
    if (level === null) {
      return null;
    }
    return {
      kind: "level",
      level,
      isDefault: level === getThinkingLevel(args.modelId, undefined),
    };
  }

  const buttonKeys =
    BUTTON_KEYS[supportsImageGenConfig(args.modelId) ? "image" : "video"];
  const values = sections.flatMap(({ key, value }) =>
    value !== undefined && buttonKeys.includes(key) ? [{ key, value }] : []
  );
  if (values.length === 0) {
    return null;
  }
  return {
    kind: "media",
    values,
    isDefault: sections.every(
      (section) => section.value === section.defaultValue
    ),
  };
}
