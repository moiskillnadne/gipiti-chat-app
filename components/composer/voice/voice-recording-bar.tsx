"use client";

import { motion } from "framer-motion";
import { X } from "lucide-react";
import { useEffect, useRef } from "react";

import { IconSwap } from "@/components/ui/icon-swap";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";
import { ArrowUpIcon, StopIcon } from "../../icons";
import { Hint } from "../hint";
import { RoundButton } from "../round-button";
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

/**
 * The row that replaces the composer's toolbar while dictating, in the same
 * slots: cancel, level (or status) and timer, stop (keeps the text) and send
 * (finishes and sends).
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
      className="flex items-center gap-1.5 p-2"
      data-testid="voice-recording-bar"
    >
      <Hint align="start" lines={[tInput("cancelHint")]}>
        <RoundButton
          // Not `disabled`: that would drop the focus from the button.
          aria-disabled={isCancelBlocked || undefined}
          aria-label={tVoice("cancel")}
          data-testid="voice-cancel-button"
          onClick={isCancelBlocked ? undefined : onCancel}
        >
          <IconSwap isAnimated>
            <X className="size-[17px] max-md:size-[19px]" strokeWidth={1.8} />
          </IconSwap>
        </RoundButton>
      </Hint>

      <motion.div
        animate={{ opacity: 1 }}
        className="flex min-w-0 flex-1 items-center gap-3 px-2"
        initial={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
      >
        {isFinalizing || isStarting || isOffline ? (
          <span className="min-w-0 flex-1 truncate text-[13px] text-ink-3">
            {tVoice(getStatusKey(phase, isOffline))}
          </span>
        ) : (
          <VoiceLevelBars
            className="min-w-0 flex-1"
            levelsStore={levelsStore}
          />
        )}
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
      </motion.div>

      <Hint isHoverOnly lines={[tInput("doneHint")]}>
        <RoundButton
          aria-disabled={!isRecording || undefined}
          aria-label={tVoice("stop")}
          data-testid="voice-done-button"
          onClick={isRecording ? onFinish : undefined}
          ref={stopButtonRef}
        >
          <IconSwap isAnimated>
            <StopIcon size={13} />
          </IconSwap>
        </RoundButton>
      </Hint>
      {isStreaming ? (
        <RoundButton
          aria-label={tInput("stop")}
          data-testid="stop-button"
          key="stop"
          onClick={() => {
            noteStopRequested();
            onStopGeneration();
          }}
          tone="ink"
        >
          <IconSwap isAnimated>
            <StopIcon size={13} />
          </IconSwap>
        </RoundButton>
      ) : (
        <RoundButton
          aria-disabled={!isRecording || isSendBlocked || undefined}
          aria-label={tVoice("finishAndSend")}
          data-testid="voice-send-button"
          key="send"
          onClick={() => {
            // A double-click on stop-generation must not reach this button.
            if (isRecording && !isSendBlocked && !isInSendGrace()) {
              onFinishAndSend();
            }
          }}
          tone="citrus"
        >
          <IconSwap isAnimated>
            <ArrowUpIcon size={16} />
          </IconSwap>
        </RoundButton>
      )}
    </div>
  );
}
