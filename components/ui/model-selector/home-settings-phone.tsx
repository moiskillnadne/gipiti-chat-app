"use client";

import {
  Brain,
  Clock,
  Monitor,
  RectangleHorizontal,
  SlidersHorizontal,
} from "lucide-react";

import { SheetCard, SheetRow } from "@/components/ui/bottom-sheet/sheet-card";
import type { MediaSettingKey } from "@/lib/model-picker/model-settings";

import { type SettingViewKey, useSettingLabels } from "./setting-labels";
import type { CurrentModelSettings } from "./use-current-model-settings";

const SETTING_ICONS: Readonly<Record<MediaSettingKey, typeof Brain>> = {
  aspectRatio: RectangleHorizontal,
  quality: SlidersHorizontal,
  duration: Clock,
  resolution: Monitor,
  mode: SlidersHorizontal,
};

type HomeSettingsPhoneProps = {
  settings: CurrentModelSettings;
  onOpen: (view: SettingViewKey) => void;
};

/** One row per setting, with its value; a row opens the setting's screen. */
export function HomeSettingsPhone({
  settings,
  onOpen,
}: HomeSettingsPhoneProps) {
  const labels = useSettingLabels();
  const { thinking, media } = settings;

  if (!(thinking || media.length > 0)) {
    return null;
  }

  return (
    <SheetCard>
      {thinking ? (
        <SheetRow
          icon={<Brain aria-hidden="true" size={20} strokeWidth={1.6} />}
          label={labels.getTitle("thinking")}
          onClick={thinking.isLocked ? undefined : () => onOpen("thinking")}
          opensView="thinking"
          value={
            thinking.level ? labels.getLevelName(thinking.level) : undefined
          }
        />
      ) : null}
      {media.map((section) => {
        const Icon = SETTING_ICONS[section.key];
        const selected = section.options.find(
          (option) => option.value === section.value
        );
        return (
          <SheetRow
            icon={<Icon aria-hidden="true" size={20} strokeWidth={1.6} />}
            key={section.key}
            label={labels.getTitle(section.key)}
            onClick={section.isLocked ? undefined : () => onOpen(section.key)}
            opensView={section.key}
            value={
              selected
                ? labels.getOptionToken(section.key, selected)
                : undefined
            }
          />
        );
      })}
    </SheetCard>
  );
}
