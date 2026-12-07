"use client";

import type { UseChatHelpers } from "@ai-sdk/react";
import equal from "fast-deep-equal";
import {
  type Dispatch,
  memo,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
} from "react";
import { toast } from "sonner";
import { useWindowSize } from "usehooks-ts";
import type { OutgoingMessage } from "@/components/chat-send-recovery";
import { useModel } from "@/contexts/model-context";
import { useWebSearch } from "@/contexts/web-search-context";
import { useIsMobile } from "@/hooks/use-mobile";
import { useSpendBanner } from "@/hooks/use-spend-banner";
import {
  supportsAttachments,
  supportsPdfInput,
  supportsToolCalling,
} from "@/lib/ai/models";
import { formatFileSize } from "@/lib/attachments/attachment-display";
import { readInputDraft, writeInputDraft } from "@/lib/chat/input-draft";
import {
  getTooLongMessageParams,
  isChatMessageTooLong,
} from "@/lib/chat/message-limits";
import { useTranslations } from "@/lib/i18n/translate";
import type { Attachment, ChatMessage } from "@/lib/types";
import type { AppUsage } from "@/lib/usage";
import { cn } from "@/lib/utils";
import { ALL_ATTACH_ACCEPT } from "./composer/attach-menu";
import { AttachmentItem, UploadingItem } from "./composer/attachment-item";
import { BalanceSpendBanner } from "./composer/balance-spend-banner";
import { ComposerActions } from "./composer/composer-actions";
import { DragOverlay } from "./composer/drag-overlay";
import { KeyboardHints } from "./composer/keyboard-hints";
import { ProjectPickerPopover } from "./composer/project-picker-popover";
import { useComposerFiles } from "./composer/use-composer-files";
import { useVoiceComposer } from "./composer/voice/use-voice-composer";
import { VoiceLiveText } from "./composer/voice/voice-live-text";
import { VoiceRecordingBar } from "./composer/voice/voice-recording-bar";
import {
  COMPOSER_TEXTAREA_MAX_HEIGHT,
  COMPOSER_TEXTAREA_MIN_HEIGHT,
  COMPOSER_TEXTAREA_TYPOGRAPHY,
} from "./composer/voice/voice-textarea";
import { useMediaLightbox } from "./elements/media-lightbox-provider";
import { PromptInputTextarea } from "./elements/prompt-input";

type MultimodalInputProps = {
  chatId: string;
  input: string;
  setInput: Dispatch<SetStateAction<string>>;
  status: UseChatHelpers<ChatMessage>["status"];
  stop: () => void;
  attachments: Attachment[];
  setAttachments: Dispatch<SetStateAction<Attachment[]>>;
  sendMessage: (message: OutgoingMessage) => Promise<void>;
  className?: string;
  /** Filled with a function that focuses the textarea. */
  focusRef?: { current: (() => void) | null };
  /** Published for the model selector: a file is still uploading. */
  uploadsPendingRef?: { current: boolean };
  /** The `isVoiceInputEnabled` flag, read on the server: no microphone button without it. */
  isVoiceInputEnabled?: boolean;
  // Kept for backward compatibility with chat.tsx; usage UI is hidden in this redesign.
  usage?: AppUsage;
};

function PureMultimodalInput({
  chatId,
  input,
  setInput,
  status,
  stop,
  attachments,
  setAttachments,
  sendMessage,
  className,
  focusRef,
  uploadsPendingRef,
  isVoiceInputEnabled = false,
}: MultimodalInputProps) {
  const tCommon = useTranslations("common.toasts");
  const tInput = useTranslations("chat.input");
  const tMedia = useTranslations("chat.media");
  const lightbox = useMediaLightbox();
  const spendBanner = useSpendBanner();
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!focusRef) {
      return;
    }
    focusRef.current = () => textareaRef.current?.focus();
    return () => {
      focusRef.current = null;
    };
  }, [focusRef]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLFormElement>(null);
  const { width } = useWindowSize();
  const isMobile = useIsMobile();
  const { currentModelId } = useModel();
  const { isWebSearchEnabled, toggleWebSearch } = useWebSearch();
  const canAttachFiles = supportsAttachments(currentModelId);
  const isPdfSupported = supportsPdfInput(currentModelId);
  // Tool-less models (Perplexity Sonar) have search built in — the Tavily
  // web-search toggle would be dead UI for them.
  const canUseTools = supportsToolCalling(currentModelId);

  const {
    uploadQueue,
    isDragging,
    handleFileChange,
    handleAttachPick,
    handleDragEnter,
    handleDragLeave,
    handleDragOver,
    handleDrop,
  } = useComposerFiles({
    canAttachFiles,
    isPdfSupported,
    setAttachments,
    fileInputRef,
    uploadsPendingRef,
  });

  const resetHeight = useCallback(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "44px";
    }
  }, []);

  // Filled below, once `submitForm` exists; the voice hook calls it through
  // this ref so it always sees the merged text.
  const sendAfterDictationRef = useRef<(() => void) | null>(null);
  const handleSendAfterDictation = useCallback(() => {
    sendAfterDictationRef.current?.();
  }, []);

  const voice = useVoiceComposer({
    chatId,
    input,
    setInput,
    textareaRef,
    containerRef,
    onSendAfterDictation: handleSendAfterDictation,
  });

  const prevChatIdRef = useRef(chatId);
  const hasMountedRef = useRef(false);

  // Restore the draft on mount and when switching chats. Runs before the
  // effect below, so the draft is read before the current input overwrites it.
  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      if (textareaRef.current) {
        const domValue = textareaRef.current.value;
        setInput(domValue || readInputDraft(chatId));
      }
      return;
    }

    if (prevChatIdRef.current !== chatId) {
      prevChatIdRef.current = chatId;
      setInput(readInputDraft(chatId));
      resetHeight();
    }
  }, [chatId, setInput, resetHeight]);

  // Storage only, no state update: see lib/chat/input-draft.ts for why.
  useEffect(() => {
    writeInputDraft(chatId, input);
  }, [chatId, input]);

  const handleInput = (event: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(event.target.value);
  };

  const submitForm = useCallback(() => {
    // Refused here, not by the server: the text stays in the composer.
    if (isChatMessageTooLong(input)) {
      toast.error(tInput("tooLong", getTooLongMessageParams(input)));
      return;
    }

    window.history.replaceState({}, "", `/chat/${chatId}`);

    sendMessage({
      role: "user",
      parts: [
        ...attachments.map((attachment) => ({
          type: "file" as const,
          url: attachment.url,
          // `filename` is the AI SDK field the UI and model read; `name` is
          // kept for the server-side text/docx inliners and older readers.
          filename: attachment.name,
          name: attachment.name,
          size: attachment.size,
          mediaType: attachment.contentType,
        })),
        {
          type: "text",
          text: input,
        },
      ],
    });

    setAttachments([]);
    resetHeight();
    setInput("");

    if (width && width > 768) {
      textareaRef.current?.focus();
    }
  }, [
    input,
    setInput,
    attachments,
    sendMessage,
    setAttachments,
    width,
    chatId,
    resetHeight,
    tInput,
  ]);

  const isStreaming = status === "submitted" || status === "streaming";
  const isVoiceSendBlocked = isStreaming || uploadQueue.length > 0;
  sendAfterDictationRef.current = () => {
    if (isVoiceSendBlocked || !input.trim()) {
      return;
    }
    submitForm();
  };
  const sendDisabled =
    !input.trim() || uploadQueue.length > 0 || voice.isActive;
  const showAttachmentRow = attachments.length > 0 || uploadQueue.length > 0;

  return (
    <div className={cn("relative flex w-full flex-col", className)}>
      <input
        accept={ALL_ATTACH_ACCEPT}
        className="-top-4 -left-4 pointer-events-none fixed size-0.5 opacity-0"
        multiple
        onChange={handleFileChange}
        ref={fileInputRef}
        tabIndex={-1}
        type="file"
      />

      {spendBanner.isVisible && spendBanner.threshold !== null && (
        <BalanceSpendBanner
          onDismiss={spendBanner.dismiss}
          percent={spendBanner.percent}
          threshold={spendBanner.threshold}
        />
      )}

      {/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: drag-and-drop file upload requires drop handlers on the composer surface */}
      <form
        className={cn(
          "relative w-full overflow-visible rounded-[20px] border border-rule bg-card shadow-md transition-[border-color,box-shadow,background-color] duration-fast ease-canon",
          "focus-within:border-ink-3 focus-within:shadow-lg",
          spendBanner.isVisible && "rounded-t-none",
          isDragging &&
            "border-citrus-deep bg-citrus-soft shadow-[0_0_0_4px_var(--citrus-soft),var(--shadow-lg)]"
        )}
        onDragEnter={handleDragEnter}
        onDragLeave={handleDragLeave}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
        onSubmit={(event) => {
          event.preventDefault();
          if (voice.isActive) {
            return;
          }
          if (isStreaming) {
            toast.error(tCommon("waitForResponse"));
            return;
          }
          submitForm();
        }}
        ref={containerRef}
      >
        {/* Kept so the text does not jump, but out of reach while dictating. */}
        <div
          className={cn(
            "flex flex-wrap items-center gap-2 px-3 pt-2.5 transition-opacity duration-fast ease-canon",
            voice.isActive && "opacity-50"
          )}
          inert={voice.isActive}
        >
          <ProjectPickerPopover />
        </div>

        {showAttachmentRow && (
          <div
            className="flex flex-wrap gap-2 px-3 pt-3"
            data-testid="attachments-preview"
          >
            {attachments.map((attachment) => (
              <AttachmentItem
                attachment={attachment}
                key={attachment.url}
                onOpen={
                  lightbox
                    ? () =>
                        lightbox.openMedia(attachment.url, {
                          mediaType: "image",
                          prompt: attachment.name,
                        })
                    : undefined
                }
                onRemove={() => {
                  setAttachments((current) =>
                    current.filter((a) => a.url !== attachment.url)
                  );
                  if (fileInputRef.current) {
                    fileInputRef.current.value = "";
                  }
                }}
                openLabel={tMedia("openImage")}
                removeLabel={tInput("removeAttachment")}
              />
            ))}
            {uploadQueue.map((entry) => (
              <UploadingItem
                filename={entry.name}
                key={entry.id}
                sizeLabel={formatFileSize(entry.size)}
                uploadingLabel={tInput("uploading")}
              />
            ))}
          </div>
        )}

        <div className="relative">
          <PromptInputTextarea
            autoFocus
            className={cn(
              "min-w-0 grow resize-none border-0! border-none! bg-transparent text-ink outline-none [-ms-overflow-style:none] [scrollbar-width:none] placeholder:text-ink-3 [&::-webkit-scrollbar]:hidden",
              COMPOSER_TEXTAREA_TYPOGRAPHY,
              // While dictating, the overlay draws the text (ink and grey).
              voice.isLive && "text-transparent"
            )}
            data-testid="multimodal-input"
            disableAutoResize={false}
            disableKeyboardSubmit={isMobile || voice.isActive}
            maxHeight={COMPOSER_TEXTAREA_MAX_HEIGHT}
            minHeight={COMPOSER_TEXTAREA_MIN_HEIGHT}
            onChange={handleInput}
            placeholder={tInput("placeholder")}
            readOnly={voice.isActive}
            ref={textareaRef}
            rows={1}
            value={voice.liveValue ?? input}
          />
          {voice.liveSegments && (
            <VoiceLiveText
              segments={voice.liveSegments}
              textareaRef={textareaRef}
            />
          )}
        </div>

        <output aria-live="polite" className="sr-only">
          {voice.announcement}
        </output>

        <ComposerActions
          canAttachFiles={canAttachFiles}
          canUseTools={canUseTools}
          isPdfSupported={isPdfSupported}
          isSendDisabled={sendDisabled}
          isStreaming={isStreaming}
          isVoiceActive={voice.isActive}
          isVoiceInputEnabled={isVoiceInputEnabled}
          isVoiceSupported={voice.isSupported}
          isWebSearchEnabled={isWebSearchEnabled}
          onAttachPick={handleAttachPick}
          onStop={stop}
          onToggleWebSearch={toggleWebSearch}
          onVoiceToggle={voice.toggle}
          recordingRow={
            <VoiceRecordingBar
              elapsedSeconds={voice.dictation.elapsedSeconds}
              isSendBlocked={isVoiceSendBlocked}
              levelsStore={voice.dictation.levelsStore}
              onCancel={voice.cancel}
              onFinish={voice.finish}
              onFinishAndSend={voice.finishAndSend}
              phase={voice.dictation.phase}
              remainingSeconds={voice.dictation.remainingSeconds}
            />
          }
          voicePhase={voice.dictation.phase}
        />

        {isDragging && <DragOverlay />}
      </form>

      <KeyboardHints isVoiceActive={voice.isActive} />
    </div>
  );
}

export const MultimodalInput = memo(
  PureMultimodalInput,
  (prevProps, nextProps) => {
    // `isVoiceInputEnabled` is not compared: the server component reads the
    // flag once per page render, so it is the same for the life of this
    // component (a flag change arrives with a navigation that remounts it).
    if (prevProps.input !== nextProps.input) {
      return false;
    }
    if (prevProps.status !== nextProps.status) {
      return false;
    }
    if (!equal(prevProps.attachments, nextProps.attachments)) {
      return false;
    }
    return true;
  }
);
