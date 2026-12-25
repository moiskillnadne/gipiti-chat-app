"use client";

import { X } from "lucide-react";
import { useEffect, useRef } from "react";

import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";
import { ArrowUpIcon, StopIcon } from "../../icons";
import { useSendGraceAfterStop } from "../use-send-grace-after-stop";
import type { VoicePhase } from "./voice-dictation-types";
import { VoiceLevelBars } from "./voice-level-bars";
import type { VoiceLevelsStore } from "./voice-levels-store";

/** The last seconds of a recording show a countdown. */
const COUNTDOWN_SECONDS = 15;

type VoiceRecordingBarProps = {
  phase: VoicePhase;
  /** No live stream: the row says when the text will appear. */
  isOffline: boolean;
  elapsedSeconds: number;
  remainingSeconds: number;
  levelsStore: VoiceLevelsStore;
  onCancel: () => void;
  onFinish: () => void;
  onFinishAndSend: () => void;
  /** Uploads are pending: the message cannot go out yet. */
  isSendBlocked: boolean;
  /** The model is answering: ↑ gives way to the stop-generation button. */
  isStreaming: boolean;
  onStopGeneration: () => void;
};

const formatTimer = (totalSeconds: number): string => {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return `${minutes}:${String(seconds).padStart(2, "0")}`;
};

const getStatusKey = (phase: VoicePhase, isOffline: boolean): string => {
  if (phase === "finalizing") {
    return isOffline ? "announceRecognizing" : "finalizing";
  }

  return isOffline ? "offline" : "connecting";
};

const BUTTON_BASE =
  "inline-flex size-[34px] shrink-0 items-center justify-center rounded-full transition-colors duration-fast ease-canon disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 [@media(hover:none)]:size-11";

/**
 * The row that replaces the composer's toolbar while dictating: cancel, timer,
 * level (or status), stop (keeps the text) and send (finishes and sends).
 */
export function VoiceRecordingBar({
  phase,
  isOffline,
  elapsedSeconds,
  remainingSeconds,
  levelsStore,
  onCancel,
  onFinish,
  onFinishAndSend,
  isSendBlocked,
  isStreaming,
  onStopGeneration,
}: VoiceRecordingBarProps) {
  const tVoice = useTranslations("chat.input.voice");
  const tInput = useTranslations("chat.input");
  const stopButtonRef = useRef<HTMLButtonElement>(null);
  const { isInSendGrace, noteStopRequested } =
    useSendGraceAfterStop(isStreaming);

  // The toolbar's mic button held the focus and is gone: keep it on the row,
  // for a keyboard user and for a chip that just became inert. A mouse click
  // on the mic never takes the focus, so it stays where it was.
  useEffect(() => {
    const { activeElement } = document;
    const hasLostFocus =
      !activeElement ||
      activeElement === document.body ||
      Boolean(activeElement.closest("[inert]"));
    if (hasLostFocus) {
      stopButtonRef.current?.focus();
    }
  }, []);
  const isFinalizing = phase === "finalizing";
  const isStarting = phase === "starting";
  const isRecording = phase === "recording";
  // Only the transcription of the whole recording takes long enough to cancel.
  const isCancelBlocked = isFinalizing && !isOffline;
  const isCountingDown =
    phase === "recording" && remainingSeconds <= COUNTDOWN_SECONDS;

  return (
    <div
      className="flex items-center gap-3 px-2.5 pt-2 pb-2.5 [@media(hover:none)]:gap-2"
      data-testid="voice-recording-bar"
    >
      <button
        aria-disabled={isCancelBlocked || undefined}
        aria-label={tVoice("cancel")}
        className={cn(
          BUTTON_BASE,
          "border border-rule bg-white text-ink hover:bg-paper-2 aria-disabled:hover:bg-white"
        )}
        // Not `disabled`: that would drop the focus from the button.
        data-testid="voice-cancel-button"
        onClick={isCancelBlocked ? undefined : onCancel}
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
          <span className="ml-2 hidden sm:inline">
            {tVoice("timeLeft", { seconds: remainingSeconds })}
          </span>
        )}
      </span>

      {isFinalizing || isStarting || isOffline ? (
        <span className="min-w-0 flex-1 truncate text-[13px] text-ink-3">
          {tVoice(getStatusKey(phase, isOffline))}
        </span>
      ) : (
        <VoiceLevelBars className="min-w-0 flex-1" levelsStore={levelsStore} />
      )}

      <button
        aria-disabled={!isRecording || undefined}
        aria-label={tVoice("stop")}
        className={cn(
          BUTTON_BASE,
          "bg-paper-2 text-ink hover:bg-rule aria-disabled:hover:bg-paper-2"
        )}
        data-testid="voice-done-button"
        onClick={isRecording ? onFinish : undefined}
        ref={stopButtonRef}
        type="button"
      >
        <StopIcon size={12} />
      </button>
      {isStreaming ? (
        <button
          aria-label={tInput("stop")}
          className="inline-flex size-[34px] shrink-0 items-center justify-center rounded-full bg-ink text-paper transition-colors duration-fast ease-canon hover:bg-ink-2 [@media(hover:none)]:size-11"
          data-testid="stop-button"
          onClick={() => {
            noteStopRequested();
            onStopGeneration();
          }}
          type="button"
        >
          <StopIcon size={12} />
        </button>
      ) : (
        <button
          aria-disabled={!isRecording || isSendBlocked || undefined}
          aria-label={tVoice("finishAndSend")}
          className={cn(
            BUTTON_BASE,
            "bg-ink text-paper hover:bg-citrus hover:text-ink aria-disabled:hover:bg-ink aria-disabled:hover:text-paper"
          )}
          data-testid="voice-send-button"
          onClick={() => {
            // A double-click on stop-generation must not reach this button.
            if (isRecording && !isSendBlocked && !isInSendGrace()) {
              onFinishAndSend();
            }
          }}
          type="button"
        >
          <ArrowUpIcon size={14} />
        </button>
      )}
    </div>
  );
}
