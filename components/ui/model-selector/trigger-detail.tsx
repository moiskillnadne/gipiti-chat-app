"use client";

import {
  type ModelButtonDetail,
  THINKING_LEVEL_BARS,
} from "@/lib/model-picker/model-settings";
import { cn } from "@/lib/utils";

import { LevelBars } from "./level-bars";
import { useSettingLabels } from "./setting-labels";
import { SwapLabel } from "@/components/ui/swap-label";

/** The words of the detail: the level's name, or the media values. */
export function useDetailText(detail: ModelButtonDetail): string | null {
  const labels = useSettingLabels();

  if (!detail) {
    return null;
  }
  if (detail.kind === "level") {
    return labels.getLevelName(detail.level);
  }
  return detail.values
    .map(({ key, value }) => labels.getToken(key, value))
    .join(" · ");
}

/** A phone has room for the first of the media values only. */
const getShortText = (text: string): string => text.split(" · ")[0];

type TriggerDetailProps = {
  detail: NonNullable<ModelButtonDetail>;
  text: string;
};

/** What follows the model name on its button; a changed setting stands out. */
export function TriggerDetail({ detail, text }: TriggerDetailProps) {
  const bars =
    detail.kind === "level" && !detail.isDefault
      ? THINKING_LEVEL_BARS[detail.level]
      : 0;

  const isDefaultLevel = detail.kind === "level" && detail.isDefault;

  return (
    <SwapLabel
      // A phone says nothing about the usual level: the name has the room.
      className={cn("flex-none", isDefaultLevel && "max-md:hidden")}
      labelClassName={cn(
        "inline-flex items-center gap-1.5",
        detail.isDefault ? "text-ink-3" : "text-ink"
      )}
      swapKey={`${bars}-${text}`}
    >
      {bars === 0 ? null : (
        <LevelBars className="text-citrus-deep" count={bars} />
      )}
      {detail.kind === "level" ? (
        <span className="max-md:hidden">{text}</span>
      ) : (
        <>
          <span className="md:hidden">{getShortText(text)}</span>
          <span className="max-md:hidden">{text}</span>
        </>
      )}
    </SwapLabel>
  );
}
