import type { UseChatHelpers } from "@ai-sdk/react";
import { AnimatePresence, useReducedMotion } from "framer-motion";
import { ArrowDownIcon } from "lucide-react";
import { memo, useEffect } from "react";
import type { VoteDto } from "@/client/shared/api/types";
import { useIsAnswerStepsEnabled } from "@/contexts/answer-steps-context";
import { ExternalImagesProvider } from "@/contexts/external-images-context";
import { useModel } from "@/contexts/model-context";
import { useMessages } from "@/hooks/use-messages";
import { useStableCallback } from "@/hooks/use-stable-callback";
import { resolveScrollBehavior } from "@/lib/dom/scroll-behavior";
import { whenIdle } from "@/lib/dom/when-idle";
import { hasPrivateToolData } from "@/lib/messages/integration-data";
import type { ChatMessage } from "@/lib/types";
import { cn } from "@/lib/utils";
import { AnswerStatus } from "./answer-steps/answer-status";
import { getHasAnswerArrived } from "./answer-steps/get-line-state";
import { LineHandoverProvider } from "./answer-steps/line-handover";
import { ChatErrorRow, type InlineChatError } from "./chat-error-row";
import type { ReconnectSource } from "./chat-reconnect";
import { ChatReconnectNotice } from "./chat-reconnect-notice";
import { Conversation, ConversationContent } from "./elements/conversation";
import { preloadResponse } from "./elements/response-loader";
import { Greeting } from "./greeting";
import { PreviewMessage, ThinkingMessage } from "./message";
import { useQuestionsState } from "./questions/questions-context";

type MessagesProps = {
  chatId: string;
  status: UseChatHelpers<ChatMessage>["status"];
  votes: VoteDto[] | undefined;
  messages: ChatMessage[];
  setMessages: UseChatHelpers<ChatMessage>["setMessages"];
  regenerate: UseChatHelpers<ChatMessage>["regenerate"];
  isReadonly: boolean;
  onStop: () => void;
  /** The failed turn, shown under the last message. */
  inlineError: InlineChatError | null;
  isRetrying: boolean;
  onRetry: () => void;
  /** A turn is being recovered: a status line shows instead of the error. */
  reconnectSource: ReconnectSource | null;
};

function PureMessages({
  chatId,
  status,
  votes,
  messages,
  setMessages,
  regenerate: latestRegenerate,
  isReadonly,
  onStop: latestOnStop,
  inlineError,
  isRetrying,
  onRetry,
  reconnectSource,
}: MessagesProps) {
  const isReconnecting = reconnectSource !== null;
  // Both are rebuilt while an answer streams; the messages get one identity.
  const regenerate = useStableCallback(latestRegenerate);
  const onStop = useStableCallback(latestOnStop);
  const { currentModelId } = useModel();
  const {
    containerRef: messagesContainerRef,
    endRef: messagesEndRef,
    isAtBottom,
    scrollToBottom,
    hasSentMessage,
  } = useMessages({
    status,
  });

  // Find the index of the last assistant message
  const lastAssistantMessageIndex = messages.reduce<number>(
    (lastIndex, message, index) =>
      message.role === "assistant" ? index : lastIndex,
    -1
  );

  const hasAnswerSteps = useIsAnswerStepsEnabled();
  const shouldReduceMotion = useReducedMotion();
  const { pendingMessageId } = useQuestionsState();

  // The first answer must not wait for the renderer.
  useEffect(() => whenIdle(preloadResponse), []);

  useEffect(() => {
    if (status === "submitted") {
      requestAnimationFrame(() => {
        const container = messagesContainerRef.current;
        if (container) {
          container.scrollTo({
            top: container.scrollHeight,
            behavior: resolveScrollBehavior("smooth", shouldReduceMotion),
          });
        }
      });
    }
  }, [status, messagesContainerRef, shouldReduceMotion]);

  const lastMessage = messages.at(-1);
  const isTurnBroken =
    hasAnswerSteps && (status === "error" || inlineError !== null);

  const thinkingMessage = status === "submitted" && !isReconnecting && (
    <ThinkingMessage key="thinking" modelId={currentModelId} />
  );

  return (
    <LineHandoverProvider listRef={messagesContainerRef}>
      {hasAnswerSteps && (
        <AnswerStatus
          isBroken={
            isTurnBroken ||
            (lastMessage?.role === "assistant" &&
              !getHasAnswerArrived(lastMessage))
          }
          isReconnecting={isReconnecting}
          status={status}
        />
      )}
      <div
        className="overscroll-behavior-contain -webkit-overflow-scrolling-touch flex-1 touch-pan-y overflow-y-scroll"
        ref={messagesContainerRef}
        style={{ overflowAnchor: "none" }}
      >
        <Conversation
          className={cn(
            "mx-auto flex min-w-0 max-w-4xl flex-col gap-4 md:gap-6",
            messages.length === 0 && "min-h-full",
            messages.length === 0 && "justify-center"
          )}
        >
          <ConversationContent
            className={cn(
              "flex flex-col gap-4 px-2 py-4 md:gap-6 md:px-4",
              messages.length === 0 && "min-h-full"
            )}
          >
            {messages.length === 0 && <Greeting />}

            <ExternalImagesProvider areBlocked={hasPrivateToolData(messages)}>
              {messages.map((message, index) => {
                const isLoading =
                  status === "streaming" && messages.length - 1 === index;
                // Anchor the elapsed timer to the preceding user message's
                // createdAt — set when the user submitted, persisted on the DB-
                // backed message, so it survives a mid-stream reload. The hook
                // falls back to mount-time Date.now() when this is null (live
                // submit before the message metadata is hydrated).
                const previousMessage =
                  index > 0 ? messages[index - 1] : undefined;
                const previousCreatedAt = previousMessage?.metadata?.createdAt;
                const streamStartedAtMs =
                  isLoading && previousCreatedAt
                    ? new Date(previousCreatedAt).getTime()
                    : null;
                return (
                  <PreviewMessage
                    chatId={chatId}
                    // A send that was taken back has no row: the older
                    // answer it leaves last is whole.
                    isAnswerLost={
                      inlineError !== null && index === messages.length - 1
                    }
                    isBusy={isReconnecting}
                    isLastAssistantMessage={index === lastAssistantMessageIndex}
                    isLoading={isLoading}
                    isNewestMessage={index === messages.length - 1}
                    isReadonly={isReadonly}
                    isTurnBroken={
                      hasAnswerSteps &&
                      (isTurnBroken || isReconnecting) &&
                      index === messages.length - 1
                    }
                    key={message.id}
                    message={message}
                    onStop={onStop}
                    regenerate={regenerate}
                    // Under a question card the padding would be all that is
                    // left in view.
                    requiresScrollPadding={
                      hasSentMessage &&
                      index === messages.length - 1 &&
                      message.id !== pendingMessageId
                    }
                    setMessages={setMessages}
                    streamStartedAtMs={streamStartedAtMs}
                    vote={
                      votes
                        ? votes.find((vote) => vote.messageId === message.id)
                        : undefined
                    }
                  />
                );
              })}
            </ExternalImagesProvider>

            {/* With the compact line the message takes its placeholder's place
              at once: a fading one would show the line twice. */}
            {hasAnswerSteps ? (
              thinkingMessage
            ) : (
              <AnimatePresence mode="wait">{thinkingMessage}</AnimatePresence>
            )}

            {reconnectSource && status !== "streaming" && (
              <ChatReconnectNotice source={reconnectSource} />
            )}

            {inlineError && !isReconnecting && (
              <ChatErrorRow
                error={inlineError}
                isRetrying={isRetrying}
                onRetry={onRetry}
              />
            )}

            <div
              className="min-h-[24px] min-w-[24px] shrink-0"
              ref={messagesEndRef}
            />
          </ConversationContent>
        </Conversation>
      </div>
      {/* Takes no room, right above the composer: the button sits 16 px over it
        however tall the composer is. */}
      <div className="relative z-10">
        {!isAtBottom && (
          <button
            aria-label="Scroll to bottom"
            className="-translate-x-1/2 absolute bottom-4 left-1/2 rounded-full border bg-background p-2 shadow-lg transition-colors hover:bg-muted"
            onClick={() => scrollToBottom("smooth")}
            type="button"
          >
            <ArrowDownIcon className="size-4" />
          </button>
        )}
      </div>
    </LineHandoverProvider>
  );
}

export const Messages = memo(PureMessages);
