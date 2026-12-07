"use client";

import { X } from "lucide-react";

import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";
import { ArrowUpIcon, StopIcon } from "../../icons";
import type { VoicePhase } from "./voice-dictation-types";
import { VoiceLevelBars } from "./voice-level-bars";
import type { VoiceLevelsStore } from "./voice-levels-store";

/** The last seconds of a recording show a countdown. */
const COUNTDOWN_SECONDS = 15;

type VoiceRecordingBarProps = {
  phase: VoicePhase;
  elapsedSeconds: number;
  remainingSeconds: number;
  levelsStore: VoiceLevelsStore;
  onCancel: () => void;
  onFinish: () => void;
  onFinishAndSend: () => void;
  /** The message cannot go out now (the model is answering, uploads pending). */
  isSendBlocked: boolean;
};

const formatTimer = (totalSeconds: number): string => {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return `${minutes}:${String(seconds).padStart(2, "0")}`;
};

const BUTTON_BASE =
  "inline-flex size-[34px] shrink-0 items-center justify-center rounded-full transition-colors duration-fast ease-canon disabled:cursor-not-allowed disabled:opacity-50 [@media(hover:none)]:size-11";

/**
 * The row that replaces the composer's toolbar while dictating: cancel, timer,
 * level (or status), stop (keeps the text) and send (finishes and sends).
 */
export function VoiceRecordingBar({
  phase,
  elapsedSeconds,
  remainingSeconds,
  levelsStore,
  onCancel,
  onFinish,
  onFinishAndSend,
  isSendBlocked,
}: VoiceRecordingBarProps) {
  const tVoice = useTranslations("chat.input.voice");
  const isFinalizing = phase === "finalizing";
  const isStarting = phase === "starting";
  const isRecording = phase === "recording";
  const isCountingDown =
    phase === "recording" && remainingSeconds <= COUNTDOWN_SECONDS;

  return (
    <div
      className="flex items-center gap-3 px-2.5 pt-2 pb-2.5"
      data-testid="voice-recording-bar"
    >
      <button
        aria-label={tVoice("cancel")}
        className={cn(
          BUTTON_BASE,
          "border border-rule bg-white text-ink hover:bg-paper-2"
        )}
        data-testid="voice-cancel-button"
        disabled={isFinalizing}
        onClick={onCancel}
        type="button"
      >
        <X className="size-4" strokeWidth={1.8} />
      </button>
      <span
        aria-hidden="true"
        className="size-2.5 shrink-0 rounded-full bg-danger motion-safe:animate-pulse"
      />
      <span
        className={cn(
          "shrink-0 font-mono text-[13px] text-ink tabular-nums",
          isCountingDown && "text-citrus-ink"
        )}
      >
        {formatTimer(elapsedSeconds)}
        {isCountingDown && (
          <span className="ml-2">
            {tVoice("timeLeft", { seconds: remainingSeconds })}
          </span>
        )}
      </span>

      {isFinalizing || isStarting ? (
        <span className="min-w-0 flex-1 truncate text-[13px] text-ink-3">
          {tVoice(isFinalizing ? "finalizing" : "connecting")}
        </span>
      ) : (
        <VoiceLevelBars className="min-w-0 flex-1" levelsStore={levelsStore} />
      )}

      <button
        aria-label={tVoice("stop")}
        className={cn(BUTTON_BASE, "bg-paper-2 text-ink hover:bg-rule")}
        data-testid="voice-done-button"
        disabled={!isRecording}
        onClick={onFinish}
        type="button"
      >
        <StopIcon size={12} />
      </button>
      <button
        aria-label={tVoice("finishAndSend")}
        className={cn(
          BUTTON_BASE,
          "bg-ink text-paper hover:bg-citrus hover:text-ink"
        )}
        data-testid="voice-send-button"
        disabled={!isRecording || isSendBlocked}
        onClick={onFinishAndSend}
        type="button"
      >
        <ArrowUpIcon size={14} />
      </button>
    </div>
  );
}
