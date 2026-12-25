"use client";

import { Brain } from "lucide-react";

import { SheetCard, SheetRow } from "@/components/ui/bottom-sheet/sheet-card";
import { THINKING_LEVEL_BARS } from "@/lib/model-picker/model-settings";

import { LevelBars } from "./level-bars";
import { RatioTile } from "./media-settings-controls";
import { type SettingViewKey, useSettingLabels } from "./setting-labels";
import type { CurrentModelSettings } from "./use-current-model-settings";

type SettingViewProps = {
  view: SettingViewKey;
  settings: CurrentModelSettings;
  /** A value was picked: it is saved, and the screen is done. */
  onPicked: () => void;
};

/** A phone screen of one setting. */
export function SettingView({ view, settings, onPicked }: SettingViewProps) {
  const labels = useSettingLabels();
  const title = labels.getTitle(view);

  if (view === "thinking") {
    const { thinking } = settings;
    if (!thinking) {
      return null;
    }
    return (
      <SheetCard aria-label={title} role="radiogroup">
        {thinking.options.map(({ level }, index) => {
          const bars = THINKING_LEVEL_BARS[level];
          return (
            <SheetRow
              hint={labels.getLevelDescription(level)}
              icon={
                bars === 0 ? (
                  <Brain aria-hidden="true" size={19} strokeWidth={1.6} />
                ) : (
                  <LevelBars className="text-citrus-deep" count={bars} />
                )
              }
              isChecked={thinking.level === level}
              isTabStop={
                thinking.level ? thinking.level === level : index === 0
              }
              key={level}
              label={labels.getLevelName(level)}
              onClick={() => {
                thinking.select(level);
                onPicked();
              }}
            />
          );
        })}
      </SheetCard>
    );
  }

  const section = settings.media.find((candidate) => candidate.key === view);
  if (!section) {
    return null;
  }
  const pick = (value: string): void => {
    settings.selectMedia(section.key, value);
    onPicked();
  };

  if (section.key === "aspectRatio") {
    return (
      <SheetCard className="p-2">
        <fieldset aria-label={title} className="grid grid-cols-5 gap-1">
          {section.options.map((option) => (
            <RatioTile
              ariaLabel={labels.getOptionName(option)}
              key={option.value}
              onSelect={() => pick(option.value)}
              selected={section.value === option.value}
              token={labels.getToken(section.key, option.value)}
              value={option.value}
            />
          ))}
        </fieldset>
      </SheetCard>
    );
  }

  return (
    <SheetCard
      aria-label={title}
      className="[&>*+*]:before:left-3.5"
      role="radiogroup"
    >
      {section.options.map((option, index) => (
        <SheetRow
          isChecked={section.value === option.value}
          isTabStop={
            section.options.some(({ value }) => value === section.value)
              ? section.value === option.value
              : index === 0
          }
          key={option.value}
          label={labels.getOptionName(option)}
          onClick={() => pick(option.value)}
        />
      ))}
    </SheetCard>
  );
}
