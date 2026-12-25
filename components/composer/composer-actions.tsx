"use client";

import type { ReactNode } from "react";

import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";
import { ArrowUpIcon, StopIcon } from "../icons";
import { AttachMenu } from "./attach-menu";
import { ImageSettingsPopover } from "./image-settings-popover";
import { ThinkPopover } from "./think-popover";
import { useSendGraceAfterStop } from "./use-send-grace-after-stop";
import { VideoSettingsPopover } from "./video-settings-popover";
import { VoiceButton } from "./voice/voice-button";
import type { VoicePhase } from "./voice/voice-dictation-types";
import { WebSearchToggle } from "./web-search-toggle";

type ComposerActionsProps = {
  isStreaming: boolean;
  canAttachFiles: boolean;
  isPdfSupported: boolean;
  hasSearchToggle: boolean;
  isWebSearchEnabled: boolean;
  onToggleWebSearch: () => void;
  onAttachPick: (accept: string) => void;
  isSendDisabled: boolean;
  onStop: () => void;
  /** The `isVoiceInputEnabled` flag: no microphone button without it. */
  isVoiceInputEnabled: boolean;
  isVoiceSupported: boolean;
  voicePhase: VoicePhase;
  onVoiceToggle: () => void;
  /** A dictation is under way: `recordingRow` replaces the whole toolbar. */
  isVoiceActive: boolean;
  recordingRow: ReactNode;
};

/** The row under the textarea: tools on the left, microphone and send/stop on the right. */
export function ComposerActions({
  isStreaming,
  canAttachFiles,
  isPdfSupported,
  hasSearchToggle,
  isWebSearchEnabled,
  onToggleWebSearch,
  onAttachPick,
  isSendDisabled,
  onStop,
  isVoiceInputEnabled,
  isVoiceSupported,
  voicePhase,
  onVoiceToggle,
  isVoiceActive,
  recordingRow,
}: ComposerActionsProps) {
  const tInput = useTranslations("chat.input");
  const { isInSendGrace, noteStopRequested } =
    useSendGraceAfterStop(isStreaming);

  if (isVoiceActive) {
    return recordingRow;
  }

  return (
    <div className="flex items-end gap-1 px-2.5 pt-2 pb-2.5">
      {/* Tools wrap onto a second line instead of squeezing each other or
          pushing the send button out of the form on narrow screens. */}
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1 *:shrink-0">
        <AttachMenu
          disabled={isStreaming || !canAttachFiles}
          isPdfSupported={isPdfSupported}
          onPick={onAttachPick}
        />
        {hasSearchToggle && (
          <WebSearchToggle
            active={isWebSearchEnabled}
            onToggle={onToggleWebSearch}
          />
        )}
        <ThinkPopover />
        <ImageSettingsPopover />
        <VideoSettingsPopover />
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {isVoiceInputEnabled && (
          <VoiceButton
            isSupported={isVoiceSupported}
            onToggle={onVoiceToggle}
            phase={voicePhase}
          />
        )}
        {isStreaming ? (
          <button
            aria-label={tInput("stop")}
            className="inline-flex size-[34px] shrink-0 items-center justify-center rounded-full bg-ink text-paper transition-colors duration-fast ease-canon hover:bg-ink-2"
            data-testid="stop-button"
            onClick={(event) => {
              event.preventDefault();
              noteStopRequested();
              onStop();
            }}
            type="button"
          >
            <StopIcon size={12} />
          </button>
        ) : (
          <button
            aria-label={tInput("send")}
            className={cn(
              "inline-flex size-[34px] shrink-0 items-center justify-center rounded-full bg-ink text-paper transition-[background-color,color,transform] duration-fast ease-canon",
              "hover:scale-[1.04] hover:bg-citrus hover:text-ink",
              isSendDisabled &&
                "pointer-events-none cursor-not-allowed bg-paper-2 text-ink-4 hover:scale-100 hover:bg-paper-2 hover:text-ink-4"
            )}
            data-testid="send-button"
            disabled={isSendDisabled}
            onClick={(event) => {
              // A double-click on stop must not submit what is typed. An answer
              // that ended by itself starts no grace: this click then sends.
              if (isInSendGrace()) {
                event.preventDefault();
              }
            }}
            type="submit"
          >
            <ArrowUpIcon size={14} />
          </button>
        )}
      </div>
    </div>
  );
}
