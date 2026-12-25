"use client";

import { SlidingSegments } from "@/components/ui/sliding-segments";
import { useTranslations } from "@/lib/i18n/translate";

import { RatioTile, SettingChipRow } from "./media-settings-controls";
import { useSettingLabels } from "./setting-labels";
import type { CurrentModelSettings } from "./use-current-model-settings";

const TITLE_CLASS = "font-medium text-[13px] text-ink";

type HomeSettingsDesktopProps = {
  settings: CurrentModelSettings;
};

/** The current model's settings, changed right in the menu. */
export function HomeSettingsDesktop({ settings }: HomeSettingsDesktopProps) {
  const labels = useSettingLabels();
  const tInput = useTranslations("chat.input");
  const { thinking, media, selectMedia } = settings;

  if (!(thinking || media.length > 0)) {
    return null;
  }

  return (
    <div className="mx-1 mt-1.5 flex flex-col gap-3 border-rule border-t px-1 pt-3 pb-1.5">
      {thinking ? (
        <div className="flex flex-col gap-2">
          <span className={TITLE_CLASS}>{labels.getTitle("thinking")}</span>
          <SlidingSegments
            ariaLabel={labels.getTitle("thinking")}
            isPhone={false}
            onChange={thinking.select}
            segments={thinking.options.map(({ level }) => ({
              value: level,
              label: labels.getLevelName(level),
            }))}
            semantics="choice"
            value={thinking.level ?? undefined}
          />
          {thinking.level ? (
            <span className="text-[13px] text-ink-3 leading-[1.4]">
              {labels.getLevelDescription(thinking.level)}
            </span>
          ) : null}
        </div>
      ) : null}
      {media.map((section) => {
        const title = labels.getTitle(section.key);
        return (
          <div className="flex flex-col gap-2" key={section.key}>
            <div className="flex items-baseline justify-between">
              <span className={TITLE_CLASS}>{title}</span>
              {section.key === "quality" && section.isLocked ? (
                <span className="text-[12px] text-ink-3">
                  {tInput("imageQualityOnly", {
                    value: labels.getToken(
                      section.key,
                      section.options[0].value
                    ),
                  })}
                </span>
              ) : null}
            </div>
            {section.key === "aspectRatio" ? (
              <fieldset aria-label={title} className="grid grid-cols-5 gap-1">
                {section.options.map((option) => (
                  <RatioTile
                    ariaLabel={labels.getOptionName(option)}
                    key={option.value}
                    onSelect={() => selectMedia(section.key, option.value)}
                    selected={section.value === option.value}
                    token={labels.getToken(section.key, option.value)}
                    value={option.value}
                  />
                ))}
              </fieldset>
            ) : (
              <fieldset aria-label={title} className="flex flex-wrap gap-1">
                <SettingChipRow
                  ariaFor={labels.getOptionName}
                  locked={section.isLocked}
                  onSelect={(option) => selectMedia(section.key, option.value)}
                  options={section.options}
                  tokenFor={(option) =>
                    labels.getOptionToken(section.key, option)
                  }
                  value={section.value}
                />
              </fieldset>
            )}
          </div>
        );
      })}
    </div>
  );
}
