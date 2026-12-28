"use client";

import { Mic } from "lucide-react";

import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";
import { RoundButton } from "../round-button";
import { preloadVoiceRun } from "./voice-run-loader";

type VoiceButtonProps = {
  /** The main button (ink) while there is nothing to send, else a second one. */
  isPrimary: boolean;
  onStart: () => void;
};

/** The toolbar's microphone: starts a dictation. */
export function VoiceButton({ isPrimary, onStart }: VoiceButtonProps) {
  const tVoice = useTranslations("chat.input.voice");

  return (
    <RoundButton
      aria-label={tVoice("start")}
      className={cn(!isPrimary && "text-ink-2")}
      data-testid="voice-button"
      onClick={onStart}
      // The dictation code is on its way before the click lands.
      onFocus={preloadVoiceRun}
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={preloadVoiceRun}
      // Keeps the focus (and the caret) in the textarea: the dictation is
      // inserted where the caret was.
      onPointerEnter={preloadVoiceRun}
      tone={isPrimary ? "ink" : "soft"}
    >
      <Mic className="size-[17px] max-md:size-[19px]" strokeWidth={1.7} />
    </RoundButton>
  );
}
