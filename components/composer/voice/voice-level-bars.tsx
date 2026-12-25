"use client";

import { useSyncExternalStore } from "react";

import { cn } from "@/lib/utils";
import type { VoiceLevelsStore } from "./voice-levels-store";

type VoiceLevelBarsProps = {
  /** Input levels 0..1, oldest first; they scroll left as new ones arrive, the newest on the right. */
  levelsStore: VoiceLevelsStore;
  className?: string;
};

const MIN_BAR_PX = 3;
const MAX_BAR_PX = 22;
/** A bar this short is silence: a faint dot. */
const SILENCE_BAR_PX = 4;

/**
 * The microphone level as scrolling bars. Under `prefers-reduced-motion` one
 * static bar stands in for them, so nothing moves.
 */
export function VoiceLevelBars({
  levelsStore,
  className,
}: VoiceLevelBarsProps) {
  const levels = useSyncExternalStore(
    levelsStore.subscribe,
    levelsStore.getSnapshot,
    levelsStore.getSnapshot
  );

  return (
    <div aria-hidden="true" className={cn("flex h-6 items-center", className)}>
      <div className="flex h-full min-w-0 flex-1 items-center justify-end gap-[3px] overflow-hidden motion-reduce:hidden">
        {levels.map((level, index) => {
          const height = MIN_BAR_PX + level * (MAX_BAR_PX - MIN_BAR_PX);

          return (
            <span
              className={cn(
                "w-[3px] shrink-0 rounded-full bg-ink",
                height < SILENCE_BAR_PX && "opacity-45"
              )}
              // The bars are positions in a fixed window, not items with an identity.
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed-size scrolling window
              key={index}
              style={{ height: `${height}px` }}
            />
          );
        })}
      </div>
      <span className="hidden h-3 w-[3px] rounded-full bg-ink-3 motion-reduce:block" />
    </div>
  );
}
