import { createUIMessageStream, JsonToSseTransformStream } from "ai";
import { ChatSDKError, type ErrorCode } from "@/lib/errors";
import type { ChatMessage } from "@/lib/types";
import type { Chat } from "@/server/db/schema";
import { getChatById } from "@/server/modules/chat/queries/get-chat-by-id";
import { getLatestStreamByChatId } from "@/server/modules/chat/queries/get-latest-stream-by-chat-id";
import { getMessageOutlineByChatId } from "@/server/modules/chat/queries/get-message-outline-by-chat-id";
import { getMessagesByIdsInChat } from "@/server/modules/chat/queries/get-messages-by-ids-in-chat";
import { convertToUIMessages } from "@/server/modules/chat/to-ui-messages";
import {
  RESUMABLE_STREAM_START_TIMEOUT_MS,
  raceWithTimeout,
} from "./resumable-turn-stream";
import { decideResumeState, shouldReplayLatestStream } from "./resume-state";
import { getStreamContext } from "./stream-context";

export type ResumeTurnResult =
  /** SSE: the live stream, or the turn's state for a client that named it. */
  | { status: "stream"; stream: ReadableStream<string> }
  /** No resumable streams here, and the client named no message. */
  | { status: "nothing_to_resume" }
  /** The chat never had a turn stream (and the client named no message). */
  | { status: "no_stream_row" }
  /** The latest stream is over (and the client named no message). */
  | { status: "stream_ended" }
  | { status: "refused"; error: ChatSDKError };

const refused = (errorCode: ErrorCode): ResumeTurnResult => ({
  status: "refused",
  error: new ChatSDKError(errorCode),
});

const refusedOrThrow = (error: unknown): ResumeTurnResult => {
  if (error instanceof ChatSDKError) {
    return { status: "refused", error };
  }
  throw error;
};

type TurnSnapshot = {
  /** Without content: the decision needs only ids, roles and times. */
  storedMessages: Awaited<ReturnType<typeof getMessageOutlineByChatId>>;
  latestStream: Awaited<ReturnType<typeof getLatestStreamByChatId>>;
};

/** The chat's own messages (an id of another chat is "not stored") and stream. */
const loadTurnSnapshot = async (chatId: string): Promise<TurnSnapshot> => {
  const [storedMessages, latestStream] = await Promise.all([
    getMessageOutlineByChatId({ chatId }),
    getLatestStreamByChatId({ chatId }),
  ]);
  return { storedMessages, latestStream };
};

/**
 * Answers a reconnecting client that named its message (`afterMessageId`) when
 * there is no stream to replay for it: one transient `data-resumeState` part
 * and, when the turn finished, one `data-appendMessage` part per assistant
 * message.
 */
const buildResumeState = async (
  chatId: string,
  { storedMessages, latestStream }: TurnSnapshot,
  afterMessageId: string
): Promise<ResumeTurnResult> => {
  const { state, messagesToAppend: answerOutlines } = decideResumeState(
    storedMessages,
    afterMessageId,
    latestStream?.createdAt ?? null,
    new Date()
  );
  // Full rows only for the answers to send.
  let messagesToAppend: Awaited<ReturnType<typeof getMessagesByIdsInChat>>;
  try {
    messagesToAppend = await getMessagesByIdsInChat({
      chatId,
      ids: answerOutlines.map((outline) => outline.id),
    });
  } catch (error) {
    return refusedOrThrow(error);
  }

  const stateStream = createUIMessageStream<ChatMessage>({
    execute: ({ writer }) => {
      writer.write({
        type: "data-resumeState",
        data: { state },
        transient: true,
      });
      for (const assistantMessage of messagesToAppend) {
        writer.write({
          type: "data-appendMessage",
          // The UI message (with `metadata`), not the raw row.
          data: JSON.stringify(convertToUIMessages([assistantMessage])[0]),
          transient: true,
        });
      }
    },
  });

  return {
    status: "stream",
    stream: stateStream.pipeThrough(new JsonToSseTransformStream()),
  };
};

/** Loads the turn's data and answers its state (errors become refusals). */
const answerResumeState = async (
  chatId: string,
  afterMessageId: string
): Promise<ResumeTurnResult> => {
  try {
    return await buildResumeState(
      chatId,
      await loadTurnSnapshot(chatId),
      afterMessageId
    );
  } catch (error) {
    return refusedOrThrow(error);
  }
};

/**
 * Reconnects `userId` to the turn of a chat. `afterMessageId` is the message
 * the client sent; without it only a live stream is answered.
 */
export const resumeTurn = async ({
  userId,
  chatId,
  afterMessageId,
}: {
  userId: string;
  chatId: string;
  afterMessageId: string | undefined;
}): Promise<ResumeTurnResult> => {
  const streamContext = getStreamContext();

  let chat: Chat | null;

  try {
    chat = await getChatById({ id: chatId });
  } catch {
    return refused("not_found:chat");
  }

  if (!chat) {
    // The POST never saved even the chat: for a client that names its message
    // that is the "not stored" case, not an error.
    return afterMessageId
      ? answerResumeState(chatId, afterMessageId)
      : refused("not_found:chat");
  }

  if (chat.userId !== userId) {
    return refused("forbidden:chat");
  }

  // No Redis: nothing to resume, only the state to report.
  if (!streamContext) {
    return afterMessageId
      ? answerResumeState(chatId, afterMessageId)
      : { status: "nothing_to_resume" };
  }

  // A client that names its message gets the stream only when it is that
  // message's turn; the messages are loaded once and reused for the state.
  let turnSnapshot: TurnSnapshot | undefined;
  if (afterMessageId) {
    try {
      turnSnapshot = await loadTurnSnapshot(chatId);
    } catch (error) {
      return refusedOrThrow(error);
    }
    if (
      !shouldReplayLatestStream(
        turnSnapshot.storedMessages,
        afterMessageId,
        turnSnapshot.latestStream?.createdAt ?? null
      )
    ) {
      return buildResumeState(chatId, turnSnapshot, afterMessageId);
    }
  }

  const recentStreamId = turnSnapshot
    ? turnSnapshot.latestStream?.id
    : (await getLatestStreamByChatId({ chatId }))?.id;

  if (!recentStreamId) {
    return { status: "no_stream_row" };
  }

  // 2.2.x `resumeExistingStream` returns:
  //   - undefined: no stream key in Redis (POST never started / TTL expired)
  //   - null: stream finished cleanly (sentinel set to DONE by publisher)
  //   - ReadableStream<string>: in-progress stream to replay
  // 2.2.x also rejects the underlying promise on ack timeout (publisher dead),
  // so wrap the call in try/catch and treat any failure as "no resume" — the
  // 15-second DB replay below handles the persisted-message fallback.
  // A resume that does not answer in time (Redis stopped responding) counts as
  // "no resume" too; a stream that arrives after that is cancelled.
  let stream: ReadableStream<string> | null | undefined;
  const resumeOutcome = await raceWithTimeout(
    streamContext.resumeExistingStream(recentStreamId),
    RESUMABLE_STREAM_START_TIMEOUT_MS,
    (lateOutcome) => {
      if (lateOutcome.status === "settled" && lateOutcome.value) {
        lateOutcome.value.cancel().catch(() => {
          // swallow — nobody reads this stream
        });
      }
    }
  );
  if (resumeOutcome.status === "settled") {
    stream = resumeOutcome.value;
  } else {
    if (resumeOutcome.status === "timeout") {
      console.warn("[chat-stream] resumeExistingStream timed out");
    } else {
      console.warn(
        "[chat-stream] resumeExistingStream rejected:",
        resumeOutcome.error instanceof Error
          ? resumeOutcome.error.message
          : resumeOutcome.error
      );
    }
    stream = null;
  }

  // Even after a clean resolve, the stream itself can error mid-pipe (the lib
  // queues `controller.error("Timeout waiting for ack")` from a racing
  // setTimeout when the publisher acks near the 1s deadline). Wrap so a
  // mid-stream error becomes a graceful close — the client's useAutoResume
  // just sees end-of-stream instead of a network crash.
  const guardErrors = (source: ReadableStream<string>) =>
    new ReadableStream<string>({
      async start(controller) {
        const reader = source.getReader();
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) {
              controller.close();
              return;
            }
            controller.enqueue(value);
          }
        } catch (error) {
          console.warn(
            "[chat-stream] resume stream errored:",
            error instanceof Error ? error.message : error
          );
          controller.close();
        } finally {
          reader.releaseLock();
        }
      },
      cancel(reason) {
        source.cancel(reason).catch(() => {
          // swallow — already cancelled
        });
      },
    });

  if (stream) {
    return { status: "stream", stream: guardErrors(stream) };
  }
  if (afterMessageId && turnSnapshot) {
    return buildResumeState(chatId, turnSnapshot, afterMessageId);
  }
  return { status: "stream_ended" };
};
