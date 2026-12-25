"use client";

import type { UseChatHelpers } from "@ai-sdk/react";
import {
  type Dispatch,
  memo,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
} from "react";
import type { OutgoingMessage } from "@/components/chat-send-recovery";
import { useModel } from "@/contexts/model-context";
import { useIsMobile } from "@/hooks/use-mobile";
import { supportsAttachments, supportsPdfInput } from "@/lib/ai/models";
import type { Attachment, ChatMessage } from "@/lib/types";
import type { AppUsage } from "@/lib/usage";
import { areComposerPropsEqual } from "./composer/are-composer-props-equal";
import { ComposerAttachmentRow } from "./composer/composer-attachment-row";
import { ComposerFrame } from "./composer/composer-frame";
import { ComposerTextarea } from "./composer/composer-textarea";
import { ComposerToolbar } from "./composer/composer-toolbar";
import { useComposerDraft } from "./composer/use-composer-draft";
import { useComposerFiles } from "./composer/use-composer-files";
import { useComposerSubmit } from "./composer/use-composer-submit";
import { useVoiceComposer } from "./composer/voice/use-voice-composer";
import { VoiceRecordingBar } from "./composer/voice/voice-recording-bar";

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
  /** What picking a model does: the chat decides. */
  onSelectModel: (modelId: string) => void;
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
  onSelectModel,
}: MultimodalInputProps) {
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
  const isMobile = useIsMobile();
  const { currentModelId } = useModel();
  const canAttachFiles = supportsAttachments(currentModelId);
  const isPdfSupported = supportsPdfInput(currentModelId);

  const files = useComposerFiles({
    canAttachFiles,
    isPdfSupported,
    setAttachments,
    fileInputRef,
    uploadsPendingRef,
  });
  const { uploadQueue, handleAttachPick } = files;

  const resetHeight = useCallback(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "44px";
    }
  }, []);

  const isStreaming = status === "submitted" || status === "streaming";
  const hasPendingUploads = uploadQueue.length > 0;
  const { submit } = useComposerSubmit({
    chatId,
    input,
    setInput,
    attachments,
    setAttachments,
    sendMessage,
    textareaRef,
    resetHeight,
    isStreaming,
    hasPendingUploads,
  });

  const voice = useVoiceComposer({
    chatId,
    input,
    setInput,
    textareaRef,
    containerRef,
    onSendAfterDictation: submit,
  });

  const isDraftSettled = useComposerDraft({
    chatId,
    input,
    setInput,
    textareaRef,
    resetHeight,
  });
  // After a dictation the toolbar comes back with a swap, not on first render.
  const hasDictatedRef = useRef(false);
  hasDictatedRef.current ||= voice.isActive;

  return (
    <ComposerFrame
      className={className}
      fileInputRef={fileInputRef}
      files={files}
      formRef={containerRef}
      onSubmit={() => {
        if (!voice.isActive) {
          submit();
        }
      }}
    >
      <ComposerAttachmentRow
        attachments={attachments}
        fileInputRef={fileInputRef}
        setAttachments={setAttachments}
        uploadQueue={uploadQueue}
      />

      <ComposerTextarea
        isKeyboardSubmitDisabled={isMobile || voice.isActive}
        isLive={voice.isLive}
        isReadOnly={voice.isActive}
        liveSegments={voice.liveSegments}
        onChange={(event) => setInput(event.target.value)}
        textareaRef={textareaRef}
        value={voice.liveValue ?? input}
      />

      <output aria-live="polite" className="sr-only">
        {voice.announcement}
      </output>

      {voice.isActive ? (
        <VoiceRecordingBar
          elapsedSeconds={voice.dictation.elapsedSeconds}
          isOffline={voice.dictation.isOffline}
          isSendBlocked={hasPendingUploads}
          isStreaming={isStreaming}
          levelsStore={voice.dictation.levelsStore}
          onCancel={voice.cancel}
          onFinish={voice.finish}
          onFinishAndSend={voice.finishAndSend}
          onStopGeneration={stop}
          phase={voice.dictation.phase}
          remainingSeconds={voice.dictation.remainingSeconds}
        />
      ) : (
        <ComposerToolbar
          hasPendingUploads={hasPendingUploads}
          hasText={input.trim() !== ""}
          isAnimated={isDraftSettled}
          isDictationAvailable={isVoiceInputEnabled && voice.isSupported}
          isReturning={hasDictatedRef.current}
          isStreaming={isStreaming}
          onAttachPick={handleAttachPick}
          onDictate={voice.toggle}
          onSelectModel={onSelectModel}
          onStop={stop}
        />
      )}
    </ComposerFrame>
  );
}

export const MultimodalInput = memo(PureMultimodalInput, areComposerPropsEqual);
