"use client";
import type { UseChatHelpers } from "@ai-sdk/react";
import { motion } from "framer-motion";
import { ChevronDownIcon } from "lucide-react";
import { memo, useMemo, useRef, useState } from "react";
import type { VoteDto } from "@/client/shared/api/types";
import { useIsAnswerStepsEnabled } from "@/contexts/answer-steps-context";
import { useBlobReadUrl } from "@/contexts/blob-read-context";
import { ImageLoadingProvider } from "@/contexts/image-loading-context";
import { useMediaDownload } from "@/hooks/use-media-download";
import { getModelById } from "@/lib/ai/models";
import { downloadFromUrl } from "@/lib/download";
import { useTranslations } from "@/lib/i18n/translate";
import { canShowAnswerChats } from "@/lib/messages/answer-chats";
import { groupToolRuns } from "@/lib/messages/group-tool-runs";
import { isHiddenDocumentResult } from "@/lib/messages/hidden-document-result";
import {
  getGeneratedImageUrls,
  hideRepeatedImages,
} from "@/lib/messages/hide-repeated-images";
import { getImageRefusalMessage } from "@/lib/messages/image-refusal-message";
import { getProposedActionId } from "@/lib/messages/integration-data";
import {
  getInterruptedReason,
  isInterruptedMessage,
} from "@/lib/messages/interrupted";
import type { ChatMessage, TurnStopReason } from "@/lib/types";
import { cn, sanitizeText } from "@/lib/utils";
import { AnswerChatList } from "./answer-chat-list";
import { AnswerSteps } from "./answer-steps/answer-steps";
import { getHasAnswerArrived } from "./answer-steps/get-line-state";
import { ThinkingLine } from "./answer-steps/thinking-line";
import { AssistantIcon } from "./assistant-icon";
import { canRetryAnswer } from "./chat-retry";
import {
  DOCUMENT_FORMAT_LABELS,
  type DocumentFormat,
  DocumentPreview,
} from "./elements/document-preview";
import { LazyResponse } from "./elements/lazy-response";
import { MediaPreview, type MediaPreviewState } from "./elements/media-preview";
import { MessageContent } from "./elements/message";
import {
  Source,
  Sources,
  SourcesContent,
  SourcesTrigger,
} from "./elements/source";
import { IntegrationActionCard } from "./integrations/integration-action-card";
import { MessageActions } from "./message-actions";
import { MessageAttachments } from "./message-attachments";
import { MessageEditor } from "./message-editor";
import { QuestionsRow } from "./questions/questions-row";
import { toast } from "./toast";
import { ToolRunRenderer } from "./tool-run-renderer";

/** `chat.messages` key of the interrupted line, by why the answer stopped. */
const INTERRUPTED_LABEL_KEYS: Record<TurnStopReason, string> = {
  user: "interrupted",
  time_limit: "interruptedTimeLimit",
  stalled: "interruptedStalled",
};

/**
 * Extract modelId from message - checks metadata first (DB messages),
 * then falls back to message parts (streaming messages).
 */
const getModelIdFromMessage = (message: ChatMessage): string | undefined => {
  // First check metadata (for messages loaded from DB)
  if (message.metadata?.modelId) {
    return message.metadata.modelId;
  }
  // Then check message parts (for streaming messages)
  const modelIdPart = message.parts.find(
    (part) => part.type === "data-modelId"
  );
  if (modelIdPart && "data" in modelIdPart) {
    return modelIdPart.data as string;
  }
  return;
};

/**
 * Map an AI SDK tool-part lifecycle state to a MediaPreview state. A media tool
 * is "generating" until its output URL arrives, "done" once it does, and
 * "error" on failure (or a finished call with no URL).
 */
const mediaStateFromToolPart = (
  state: string,
  hasUrl: boolean
): Exclude<MediaPreviewState, "stopped"> => {
  if (state === "output-error" || (state === "output-available" && !hasUrl)) {
    return "error";
  }
  return hasUrl ? "done" : "generating";
};

/** Tool part types that render as a downloadable document card. */
const DOCUMENT_FORMAT_BY_TOOL_TYPE = {
  "tool-generatePdf": "pdf",
  "tool-generateDocx": "docx",
  "tool-generateMarkdown": "markdown",
  "tool-generateTxt": "txt",
  "tool-generateCsv": "csv",
  "tool-generatePptx": "pptx",
} as const satisfies Record<string, DocumentFormat>;

const NO_PARTS: ChatMessage["parts"] = [];

type DocumentToolType = keyof typeof DOCUMENT_FORMAT_BY_TOOL_TYPE;

type DocumentToolPart = Extract<
  ChatMessage["parts"][number],
  { type: DocumentToolType }
>;

const isDocumentToolPart = (
  part: ChatMessage["parts"][number]
): part is DocumentToolPart => part.type in DOCUMENT_FORMAT_BY_TOOL_TYPE;

/** Read the generated file URL from a finished document tool call, if any. */
const documentUrlFromToolPart = (
  part: DocumentToolPart
): string | undefined => {
  if (part.state !== "output-available") {
    return;
  }
  switch (part.type) {
    case "tool-generatePdf":
      return part.output?.pdfUrl;
    case "tool-generateDocx":
      return part.output?.docxUrl;
    case "tool-generateMarkdown":
      return part.output?.markdownUrl;
    case "tool-generateCsv":
      return part.output?.csvUrl;
    case "tool-generatePptx":
      return part.output?.pptxUrl;
    default:
      return part.output?.txtUrl;
  }
};

const PurePreviewMessage = ({
  chatId,
  message,
  vote,
  isLoading,
  setMessages,
  regenerate,
  isReadonly,
  isBusy,
  requiresScrollPadding,
  isLastAssistantMessage,
  isNewestMessage,
  isTurnBroken,
  isAnswerLost,
  streamStartedAtMs,
  onStop,
}: {
  chatId: string;
  message: ChatMessage;
  vote: VoteDto | undefined;
  isLoading: boolean;
  setMessages: UseChatHelpers<ChatMessage>["setMessages"];
  regenerate: UseChatHelpers<ChatMessage>["regenerate"];
  isReadonly: boolean;
  /** A turn is being recovered: nothing may start a second one (no regenerate, no edit). */
  isBusy: boolean;
  requiresScrollPadding: boolean;
  isLastAssistantMessage: boolean;
  isNewestMessage: boolean;
  /** The last turn failed or its connection was lost; compact line only. */
  isTurnBroken: boolean;
  /** The error row under this answer says it did not arrive. */
  isAnswerLost: boolean;
  streamStartedAtMs: number | null;
  onStop: () => void;
}) => {
  const t = useTranslations("chat.messages");
  const tModels = useTranslations("modelList");
  const tMedia = useTranslations("chat.media");
  const [mode, setMode] = useState<"view" | "edit">("view");

  // Resolve a human label for the media-preview model chip. getModelById maps
  // the model id to its translation key; a missing key returns the key itself
  // (contains "."), so we hide the chip in that case.
  const resolveModelLabel = (modelId: string): string | undefined => {
    const model = getModelById(modelId);
    if (!model) {
      return;
    }
    const label = tModels(model.name);
    return label.includes(".") ? undefined : label;
  };

  const downloadMedia = useMediaDownload();
  const toReadUrl = useBlobReadUrl();

  const downloadDocument = async (
    documentUrl: string,
    format: DocumentFormat,
    title?: string
  ) => {
    const { extension } = DOCUMENT_FORMAT_LABELS[format];
    try {
      await downloadFromUrl(
        toReadUrl(documentUrl),
        `${title?.trim() || "document"}.${extension}`
      );
    } catch {
      toast({ type: "error", description: t("downloadFileError") });
    }
  };

  const canRetry = canRetryAnswer(message, isLastAssistantMessage);

  const attachmentsFromMessage = message.parts.filter(
    (part) => part.type === "file"
  );

  const groupedParts = useMemo(
    () => groupToolRuns(message.parts ?? []),
    [message.parts]
  );

  // The compact line stands above the answer instead of the tool-run card.
  const hasAnswerSteps =
    useIsAnswerStepsEnabled() && message.role === "assistant";
  const runParts = useMemo(
    () =>
      groupedParts.find((part) => part.type === "run-group")?.parts ?? NO_PARTS,
    [groupedParts]
  );
  // One element with one key: it moves to where the first step is, keeping its
  // timers and its open window.
  const answerSteps = hasAnswerSteps && (
    <AnswerSteps
      isFinished={!isTurnBroken && getHasAnswerArrived(message)}
      isLoading={isLoading}
      key="answer-steps"
      modelId={getModelIdFromMessage(message)}
      parts={message.parts}
      runParts={runParts}
    />
  );
  // Until there is a step, the line stands at the top.
  const hasRunGroup = runParts !== NO_PARTS;

  // A message that arrives takes the place of the placeholder line: no fade.
  const [isArriving] = useState(() => hasAnswerSteps && isLoading);

  // The list of past chats slides in only under an answer seen being written.
  const hasStreamedRef = useRef(false);
  if (isLoading) {
    hasStreamedRef.current = true;
  }

  const generatedImageUrls =
    message.role === "assistant" ? getGeneratedImageUrls(message.parts) : [];

  // Web citations from models with built-in search (Perplexity Sonar) arrive
  // as source-url parts; rendered as a collapsible list under the response.
  const sourceParts = useMemo(
    () => (message.parts ?? []).filter((part) => part.type === "source-url"),
    [message.parts]
  );

  return (
    <ImageLoadingProvider value={isNewestMessage ? "eager" : "lazy"}>
      <motion.div
        animate={{ opacity: 1 }}
        className="group/message w-full"
        data-role={message.role}
        data-testid={`message-${message.role}`}
        initial={isArriving ? false : { opacity: 0 }}
      >
        <div
          className={cn("flex w-full items-start gap-2 md:gap-3", {
            "justify-end": message.role === "user" && mode !== "edit",
            "justify-start": message.role === "assistant",
            "md:gap-2": hasAnswerSteps,
          })}
        >
          {message.role === "assistant" && (
            <AssistantIcon
              // The line is the one moving thing of the new look.
              isLoading={isLoading && !hasAnswerSteps}
              modelId={getModelIdFromMessage(message)}
            />
          )}

          <div
            className={cn("flex min-w-0 flex-col", {
              "gap-2 md:gap-4":
                message.role === "assistant" ||
                message.parts?.some((p) => p.type === "text" && p.text?.trim()),
              "min-h-96": message.role === "assistant" && requiresScrollPadding,
              "w-full":
                hasAnswerSteps ||
                (message.role === "assistant" &&
                  message.parts?.some(
                    (p) =>
                      (p.type === "text" && p.text?.trim()) ||
                      p.type === "data-mediaGeneration" ||
                      p.type === "data-imageGenerationFinish" ||
                      p.type === "data-videoGenerationFinish" ||
                      (p.type === "tool-generateImage" &&
                        !isHiddenDocumentResult(p)) ||
                      p.type === "tool-askUser" ||
                      getProposedActionId(p) !== null ||
                      (isDocumentToolPart(p) && !isHiddenDocumentResult(p))
                  )) ||
                mode === "edit",
              "max-w-[calc(100%-2.5rem)] sm:max-w-[min(fit-content,80%)]":
                message.role === "user" && mode !== "edit",
            })}
          >
            {message.role === "user" && (
              <MessageAttachments parts={attachmentsFromMessage} />
            )}

            {[
              !hasRunGroup && answerSteps,
              ...groupedParts.map((part, index) => {
                const key = `message-${message.id}-part-${index}`;

                if (part.type === "run-group") {
                  if (hasAnswerSteps) {
                    return answerSteps;
                  }
                  return (
                    <ToolRunRenderer
                      group={part}
                      isLastAssistantMessage={isLastAssistantMessage}
                      isMessageLoading={isLoading}
                      key={part.key}
                      streamStartedAtMs={streamStartedAtMs}
                    />
                  );
                }

                if (part.type === "tool-askUser") {
                  return (
                    <QuestionsRow
                      isLoading={isLoading}
                      key={key}
                      message={message}
                      part={part}
                    />
                  );
                }

                const proposedActionId = getProposedActionId(part);
                if (proposedActionId) {
                  return (
                    <IntegrationActionCard
                      actionId={proposedActionId}
                      isReadonly={isReadonly}
                      key={key}
                    />
                  );
                }

                // Tool-generated media renders as a standalone card outside the
                // tool-run box (kept out of the run-group by groupToolRuns).
                if (part.type === "tool-generateImage") {
                  if (isHiddenDocumentResult(part)) {
                    return null;
                  }
                  const imageUrl =
                    part.state === "output-available"
                      ? part.output?.imageUrl
                      : undefined;
                  const refusalReason =
                    part.state === "output-available"
                      ? part.output?.refusalReason
                      : undefined;
                  const isEmailBonusOffered =
                    part.state === "output-available"
                      ? part.output?.isEmailBonusOffered
                      : undefined;

                  return (
                    <MediaPreview
                      errorMessage={getImageRefusalMessage(
                        refusalReason,
                        tMedia,
                        isEmailBonusOffered
                      )}
                      key={key}
                      mediaType="image"
                      onDownload={
                        imageUrl
                          ? () => downloadMedia(imageUrl, "image")
                          : undefined
                      }
                      prompt={part.input?.prompt}
                      state={mediaStateFromToolPart(
                        part.state,
                        Boolean(imageUrl)
                      )}
                      url={imageUrl}
                    />
                  );
                }

                // Tool-generated documents share one card; only the output URL
                // field and the download extension differ per format.
                if (isDocumentToolPart(part)) {
                  if (isHiddenDocumentResult(part)) {
                    return null;
                  }
                  const format = DOCUMENT_FORMAT_BY_TOOL_TYPE[part.type];
                  const documentUrl = documentUrlFromToolPart(part);
                  const documentTitle = part.input?.title;

                  return (
                    <DocumentPreview
                      format={format}
                      key={key}
                      onDownload={
                        documentUrl
                          ? () =>
                              downloadDocument(
                                documentUrl,
                                format,
                                documentTitle
                              )
                          : undefined
                      }
                      state={mediaStateFromToolPart(
                        part.state,
                        Boolean(documentUrl)
                      )}
                      title={documentTitle}
                      url={documentUrl}
                    />
                  );
                }

                if (part.type === "data-mediaGeneration") {
                  const {
                    documentId,
                    mediaType,
                    status,
                    prompt,
                    modelId,
                    url,
                    durationSeconds,
                    errorMessage,
                    aspectRatio,
                  } = part.data;

                  return (
                    <MediaPreview
                      aspectRatio={aspectRatio}
                      durationSeconds={durationSeconds}
                      errorMessage={errorMessage}
                      key={documentId}
                      mediaType={mediaType}
                      modelLabel={resolveModelLabel(modelId)}
                      onDownload={
                        url ? () => downloadMedia(url, mediaType) : undefined
                      }
                      onRegenerate={
                        isReadonly || isBusy || !canRetry
                          ? undefined
                          : () => regenerate()
                      }
                      onStop={
                        !isReadonly && isLoading && status === "generating"
                          ? onStop
                          : undefined
                      }
                      prompt={prompt}
                      state={status}
                      url={url}
                    />
                  );
                }

                // Back-compat: historical messages persisted before the unified
                // mediaGeneration part still carry these finish parts.
                if (part.type === "data-imageGenerationFinish") {
                  const { imageUrl, userPrompt, responseId } = part.data;

                  return (
                    <MediaPreview
                      key={responseId}
                      mediaType="image"
                      onDownload={
                        imageUrl
                          ? () => downloadMedia(imageUrl, "image")
                          : undefined
                      }
                      onRegenerate={
                        isReadonly || isBusy || !canRetry
                          ? undefined
                          : () => regenerate()
                      }
                      prompt={userPrompt}
                      state="done"
                      url={imageUrl}
                    />
                  );
                }

                if (part.type === "data-videoGenerationFinish") {
                  const { videoUrl, userPrompt, responseId, durationSeconds } =
                    part.data;

                  return (
                    <MediaPreview
                      durationSeconds={durationSeconds}
                      key={responseId}
                      mediaType="video"
                      onDownload={
                        videoUrl
                          ? () => downloadMedia(videoUrl, "video")
                          : undefined
                      }
                      onRegenerate={
                        isReadonly || isBusy || !canRetry
                          ? undefined
                          : () => regenerate()
                      }
                      prompt={userPrompt}
                      state="done"
                      url={videoUrl}
                    />
                  );
                }

                if (part.type === "text") {
                  if (mode === "view") {
                    const written = sanitizeText(part.text);
                    const shown = hideRepeatedImages(
                      written,
                      generatedImageUrls,
                      {
                        isWriting: isLoading,
                      }
                    );
                    // The text was only the picture its card already shows.
                    if (shown !== written && !shown.trim()) {
                      return null;
                    }

                    return (
                      <div key={key}>
                        <MessageContent
                          className={cn({
                            "w-fit break-words rounded-lg rounded-br-xs bg-ink px-4 py-2.5 text-left text-paper shadow-sm":
                              message.role === "user",
                            "overflow-visible bg-transparent px-0 py-0 text-left":
                              message.role === "assistant",
                          })}
                          data-testid="message-content"
                        >
                          <LazyResponse>{shown}</LazyResponse>
                        </MessageContent>
                      </div>
                    );
                  }

                  if (mode === "edit") {
                    return (
                      <div
                        className="flex w-full flex-row items-start gap-3"
                        key={key}
                      >
                        <div className="size-8" />
                        <div className="min-w-0 flex-1">
                          <MessageEditor
                            chatId={chatId}
                            key={message.id}
                            message={message}
                            regenerate={regenerate}
                            setMessages={setMessages}
                            setMode={setMode}
                          />
                        </div>
                      </div>
                    );
                  }
                }

                return null;
              }),
            ]}

            {message.role === "assistant" && sourceParts.length > 0 && (
              <Sources className="mb-0">
                <SourcesTrigger count={sourceParts.length}>
                  <p className="font-medium">
                    {t("sourcesUsed", { count: sourceParts.length })}
                  </p>
                  <ChevronDownIcon className="size-4" />
                </SourcesTrigger>
                <SourcesContent>
                  {sourceParts.map((part) => (
                    <Source
                      href={part.url}
                      key={part.sourceId}
                      title={part.title ?? part.url}
                    />
                  ))}
                </SourcesContent>
              </Sources>
            )}

            {message.role === "assistant" && isInterruptedMessage(message) && (
              <p
                className="text-muted-foreground text-xs"
                data-testid="message-interrupted"
              >
                {t(INTERRUPTED_LABEL_KEYS[getInterruptedReason(message)])}
              </p>
            )}

            {canShowAnswerChats({
              isAssistant: message.role === "assistant",
              isLoading,
              isBusy,
              isNewestMessage,
              isAnswerLost,
            }) && (
              <AnswerChatList
                isAnimated={hasStreamedRef.current}
                parts={message.parts}
              />
            )}

            {!isReadonly && (
              <MessageActions
                chatId={chatId}
                isLastAssistantMessage={isLastAssistantMessage}
                isLoading={isLoading}
                key={`action-${message.id}`}
                message={message}
                regenerate={isBusy || !canRetry ? undefined : regenerate}
                setMode={isBusy ? undefined : setMode}
                vote={vote}
              />
            )}
          </div>
        </div>
      </motion.div>
    </ImageLoadingProvider>
  );
};

/**
 * Re-renders only when a prop changes, by identity: the list passes stable
 * handlers, and `useChat` gives a message a new object on every change (the
 * streamed one is mutated in place before its first copy, so comparing its
 * contents would skip that update). Shared state comes through contexts, which
 * reach past the memo.
 */
export const PreviewMessage = memo(PurePreviewMessage);

type ThinkingMessageProps = {
  modelId?: string;
};

export const ThinkingMessage = ({ modelId }: ThinkingMessageProps) => {
  const t = useTranslations("chat.messages");
  const role = "assistant";
  const hasAnswerSteps = useIsAnswerStepsEnabled();

  return (
    <motion.div
      animate={{ opacity: 1 }}
      className="group/message w-full"
      data-role={role}
      data-testid="message-assistant-loading"
      exit={{ opacity: 0, transition: { duration: 0.5 } }}
      initial={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
    >
      <div
        className={cn("flex items-start justify-start gap-3", {
          "gap-2": hasAnswerSteps,
        })}
      >
        <AssistantIcon isLoading={!hasAnswerSteps} modelId={modelId} />

        <div
          className={cn("flex w-full flex-col gap-2 md:gap-4", {
            "min-w-0": hasAnswerSteps,
          })}
        >
          {hasAnswerSteps ? (
            <ThinkingLine />
          ) : (
            <div className="p-0 text-muted-foreground text-sm">
              {t("thinking")}
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
};
