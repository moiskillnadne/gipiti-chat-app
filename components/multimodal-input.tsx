"use client";

import type { UseChatHelpers } from "@ai-sdk/react";
import { motion } from "framer-motion";
import {
  type Dispatch,
  memo,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type { OutgoingMessage } from "@/components/chat-send-recovery";
import { useReportPaywallBusy } from "@/components/paywall/paywall-context";
import { QuestionCard } from "@/components/questions/question-card";
import type { ComposerQuestions } from "@/components/questions/questions-types";
import { useModel } from "@/contexts/model-context";
import { useIsMobile } from "@/hooks/use-mobile";
import { supportsAttachments, supportsPdfInput } from "@/lib/ai/models";
import { getPhotoLimitNotice } from "@/lib/chat/photo-limit-notice";
import type { Attachment, ChatMessage } from "@/lib/types";
import type { AppUsage } from "@/lib/usage";
import { cn } from "@/lib/utils";
import { areComposerPropsEqual } from "./composer/are-composer-props-equal";
import { ComposerAttachmentRow } from "./composer/composer-attachment-row";
import { ComposerFrame } from "./composer/composer-frame";
import { useComposerMotion } from "./composer/composer-motion";
import { ComposerTextarea } from "./composer/composer-textarea";
import { ComposerToolbar } from "./composer/composer-toolbar";
import { useComposerDraft } from "./composer/use-composer-draft";
import { useComposerExpansion } from "./composer/use-composer-expansion";
import { useComposerFiles } from "./composer/use-composer-files";
import {
  getQuestionsBlock,
  useComposerQuestions,
} from "./composer/use-composer-questions";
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
  /** What picking a model does: the chat decides. */
  onSelectModel: (modelId: string) => void;
  // Kept for backward compatibility with chat.tsx; usage UI is hidden in this redesign.
  usage?: AppUsage;
  /** Questions whose card takes the composer's place; null while closed. */
  questions?: ComposerQuestions | null;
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
  onSelectModel,
  questions = null,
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
  const [isAddMenuOpen, setIsAddMenuOpen] = useState(false);
  const [isModelMenuOpen, setIsModelMenuOpen] = useState(false);
  const hasText = input.trim() !== "";
  const hasFiles = attachments.length > 0 || hasPendingUploads;
  const photoLimitNotice = getPhotoLimitNotice(currentModelId, attachments);
  const isAnimated = isMobile && isDraftSettled;
  const expansion = useComposerExpansion({
    formRef: containerRef,
    textareaRef,
    // As typed, spaces and new lines too: they take room in the field.
    hasText: input !== "",
    hasFiles,
    isDictating: voice.isActive,
    isOverlayOpen: isAddMenuOpen || isModelMenuOpen,
    isAnimated,
  });
  const composerMotion = useComposerMotion({
    isPhone: isMobile,
    isAnimated,
    isExpanded: expansion.isExpanded,
    hasFiles,
    hasFilesNotice: photoLimitNotice !== null,
    isDictating: voice.isActive,
  });

  // The payment window does not open by itself over any of these.
  useReportPaywallBusy(
    hasText || hasFiles || voice.isActive || isStreaming || questions !== null
  );

  // After a dictation the toolbar comes back with a swap, not on first render.
  const hasDictatedRef = useRef(false);
  hasDictatedRef.current ||= voice.isActive;

  const { shownQuestions, submitAnswers, dismissQuestions } =
    useComposerQuestions({
      chatId,
      questions,
      block: getQuestionsBlock({
        isWorking: voice.isActive || hasPendingUploads,
        // Until the draft is back nobody knows whether it keeps the card away.
        isBriefly: !isDraftSettled || isAddMenuOpen || isModelMenuOpen,
      }),
      textareaRef,
      sendMessage,
    });

  // Hidden, not unmounted, under a card: the draft, files and hooks stay.
  const frame = (
    <ComposerFrame
      className={cn(className, shownQuestions && "hidden")}
      expansion={expansion}
      fileInputRef={fileInputRef}
      files={files}
      formRef={containerRef}
      isAnimated={isAnimated}
      isPhone={isMobile}
      motion={composerMotion.form}
      onSubmit={() => {
        if (!voice.isActive) {
          submit();
        }
      }}
    >
      <ComposerAttachmentRow
        attachments={attachments}
        fileInputRef={fileInputRef}
        motion={composerMotion.child}
        onControlGone={expansion.syncFocus}
        photoLimitNotice={photoLimitNotice}
        setAttachments={setAttachments}
        uploadQueue={uploadQueue}
      />

      <ComposerTextarea
        isClosing={expansion.isMoving && !expansion.isExpanded}
        isKeyboardSubmitDisabled={isMobile || voice.isActive}
        isLive={voice.isLive}
        isReadOnly={voice.isActive}
        liveSegments={voice.liveSegments}
        motion={composerMotion.child}
        onChange={(event) => setInput(event.target.value)}
        textareaRef={textareaRef}
        value={voice.liveValue ?? input}
      />

      <output aria-live="polite" className="sr-only">
        {voice.announcement}
      </output>

      {voice.isActive ? (
        <motion.div
          {...composerMotion.child}
          className="max-md:col-span-full max-md:row-start-3"
        >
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
        </motion.div>
      ) : (
        <ComposerToolbar
          hasPendingUploads={hasPendingUploads}
          hasText={hasText}
          isAnimated={isDraftSettled}
          isDictationAvailable={voice.isSupported}
          isReturning={hasDictatedRef.current}
          isStreaming={isStreaming}
          motion={composerMotion.child}
          onAddMenuOpenChange={setIsAddMenuOpen}
          onAttachPick={handleAttachPick}
          onControlGone={expansion.syncFocus}
          onDictate={voice.toggle}
          onModelMenuOpenChange={setIsModelMenuOpen}
          onSelectModel={onSelectModel}
          onStop={stop}
        />
      )}
    </ComposerFrame>
  );

  return (
    <>
      {shownQuestions && (
        <QuestionCard
          composerRef={containerRef}
          key={shownQuestions.messageId}
          onDismiss={dismissQuestions}
          onSubmit={submitAnswers}
          questions={shownQuestions}
        />
      )}
      {frame}
    </>
  );
}

export const MultimodalInput = memo(PureMultimodalInput, areComposerPropsEqual);
