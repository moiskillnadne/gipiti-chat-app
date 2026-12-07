"use client";

import { Mic } from "lucide-react";

import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";
import type { VoicePhase } from "./voice-dictation-types";

type VoiceButtonProps = {
  phase: VoicePhase;
  isSupported: boolean;
  /** Starts a dictation, or finishes the one in progress. */
  onToggle: () => void;
};

/** The microphone button left of send: outlined, red while recording. */
export function VoiceButton({
  phase,
  isSupported,
  onToggle,
}: VoiceButtonProps) {
  const tVoice = useTranslations("chat.input.voice");
  const isRecording = phase === "recording";
  const isBusy = phase === "starting" || phase === "finalizing";

  const button = (
    <button
      aria-disabled={isBusy || undefined}
      aria-label={tVoice(isRecording ? "stop" : "start")}
      className={cn(
        "inline-flex size-[34px] shrink-0 items-center justify-center rounded-full border border-rule bg-white text-ink transition-colors duration-fast ease-canon [@media(hover:none)]:size-11",
        "hover:bg-paper-2 disabled:cursor-not-allowed disabled:text-ink-4 disabled:hover:bg-white",
        "aria-disabled:cursor-not-allowed aria-disabled:text-ink-4 aria-disabled:hover:bg-white",
        isRecording &&
          "border-danger bg-danger-soft text-danger-ink hover:bg-danger-soft"
      )}
      data-testid="voice-button"
      disabled={!isSupported}
      // Not `disabled` while busy: that would drop the focus from the button.
      onClick={isBusy ? undefined : onToggle}
      // Keeps the focus (and the caret) in the textarea: the dictation is
      // inserted where the caret was.
      onMouseDown={(event) => event.preventDefault()}
      type="button"
    >
      <Mic className="size-4" strokeWidth={1.7} />
    </button>
  );

  if (isSupported) {
    return button;
  }

  return (
    <TooltipProvider>
      <Tooltip>
        {/* A disabled button fires no pointer events, so the span carries the tooltip. */}
        <TooltipTrigger asChild>
          <span className="inline-flex">{button}</span>
        </TooltipTrigger>
        <TooltipContent>{tVoice("unsupported")}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
