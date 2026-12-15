import {
  createUIMessageStream,
  JsonToSseTransformStream,
  UI_MESSAGE_STREAM_HEADERS,
} from "ai";
import { differenceInSeconds } from "date-fns";
import { z } from "zod";
import { ChatSDKError } from "@/lib/errors";
import type { ChatMessage } from "@/lib/types";
import type { Chat } from "@/server/db/schema";
import { auth } from "@/server/modules/auth/next-auth";
import { getChatById } from "@/server/modules/chat/queries/get-chat-by-id";
import { getLatestStreamByChatId } from "@/server/modules/chat/queries/get-latest-stream-by-chat-id";
import { getMessageOutlineByChatId } from "@/server/modules/chat/queries/get-message-outline-by-chat-id";
import { getMessagesByChatId } from "@/server/modules/chat/queries/get-messages-by-chat-id";
import { getMessagesByIdsInChat } from "@/server/modules/chat/queries/get-messages-by-ids-in-chat";
import { convertToUIMessages } from "@/server/modules/chat/to-ui-messages";
import {
  RESUMABLE_STREAM_START_TIMEOUT_MS,
  raceWithTimeout,
} from "../../_lib/resumable-turn-stream";
import {
  decideResumeState,
  shouldReplayLatestStream,
} from "../../_lib/resume-state";
import { getStreamContext } from "../../_lib/stream-context";

// Matches POST /api/chat: a resumed stream follows its producer, which can run
// for the producer's whole lifetime.
export const maxDuration = 800;

const EVENT_STREAM_INIT = { status: 200, headers: UI_MESSAGE_STREAM_HEADERS };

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
const buildResumeStateResponse = async (
  chatId: string,
  { storedMessages, latestStream }: TurnSnapshot,
  afterMessageId: string
): Promise<Response> => {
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
    if (error instanceof ChatSDKError) {
      return error.toResponse();
    }
    throw error;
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

  return new Response(
    stateStream.pipeThrough(new JsonToSseTransformStream()),
    EVENT_STREAM_INIT
  );
};

/** Loads the turn's data and answers its state (errors become responses). */
const respondWithResumeState = async (
  chatId: string,
  afterMessageId: string
): Promise<Response> => {
  try {
    return await buildResumeStateResponse(
      chatId,
      await loadTurnSnapshot(chatId),
      afterMessageId
    );
  } catch (error) {
    if (error instanceof ChatSDKError) {
      return error.toResponse();
    }
    throw error;
  }
};

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: chatId } = await params;

  // Optional: a client that reconnects names the message it sent, and gets the
  // turn's state when there is nothing to resume. Without it the route behaves
  // as it always did (tabs opened before the deploy).
  const rawAfterMessageId = new URL(request.url).searchParams.get(
    "afterMessageId"
  );
  const parsedAfterMessageId =
    rawAfterMessageId === null
      ? undefined
      : z.string().uuid().safeParse(rawAfterMessageId);
  if (parsedAfterMessageId && !parsedAfterMessageId.success) {
    return new ChatSDKError("bad_request:api").toResponse();
  }
  const afterMessageId = parsedAfterMessageId?.data;

  const streamContext = getStreamContext();
  const resumeRequestedAt = new Date();

  if (!(streamContext || afterMessageId)) {
    return new Response(null, { status: 204 });
  }

  if (!chatId) {
    return new ChatSDKError("bad_request:api").toResponse();
  }

  const session = await auth();

  if (!session?.user) {
    return new ChatSDKError("unauthorized:chat").toResponse();
  }

  let chat: Chat | null;

  try {
    chat = await getChatById({ id: chatId });
  } catch {
    return new ChatSDKError("not_found:chat").toResponse();
  }

  if (!chat) {
    // The POST never saved even the chat: for a client that names its message
    // that is the "not stored" case, not an error.
    return afterMessageId
      ? respondWithResumeState(chatId, afterMessageId)
      : new ChatSDKError("not_found:chat").toResponse();
  }

  if (chat.userId !== session.user.id) {
    return new ChatSDKError("forbidden:chat").toResponse();
  }

  // No Redis: nothing to resume, only the state to report.
  if (!streamContext) {
    return afterMessageId
      ? respondWithResumeState(chatId, afterMessageId)
      : new Response(null, { status: 204 });
  }

  // A client that names its message gets the stream only when it is that
  // message's turn; the messages are loaded once and reused for the state.
  let turnSnapshot: TurnSnapshot | undefined;
  if (afterMessageId) {
    try {
      turnSnapshot = await loadTurnSnapshot(chatId);
    } catch (error) {
      if (error instanceof ChatSDKError) {
        return error.toResponse();
      }
      throw error;
    }
    if (
      !shouldReplayLatestStream(
        turnSnapshot.storedMessages,
        afterMessageId,
        turnSnapshot.latestStream?.createdAt ?? null
      )
    ) {
      return buildResumeStateResponse(chatId, turnSnapshot, afterMessageId);
    }
  }

  const recentStreamId = turnSnapshot
    ? turnSnapshot.latestStream?.id
    : (await getLatestStreamByChatId({ chatId }))?.id;

  if (!recentStreamId) {
    return new ChatSDKError("not_found:stream").toResponse();
  }

  const emptyDataStream = createUIMessageStream<ChatMessage>({
    // biome-ignore lint/suspicious/noEmptyBlockStatements: "Needs to exist"
    execute: () => {},
  });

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

  /*
   * For when the generation is streaming during SSR
   * but the resumable stream has concluded at this point.
   */
  if (!stream) {
    if (afterMessageId && turnSnapshot) {
      return buildResumeStateResponse(chatId, turnSnapshot, afterMessageId);
    }

    const messages = await getMessagesByChatId({ id: chatId });
    const mostRecentMessage = messages.at(-1);

    if (!mostRecentMessage) {
      return new Response(emptyDataStream, EVENT_STREAM_INIT);
    }

    if (mostRecentMessage.role !== "assistant") {
      return new Response(emptyDataStream, EVENT_STREAM_INIT);
    }

    const messageCreatedAt = new Date(mostRecentMessage.createdAt);

    if (differenceInSeconds(resumeRequestedAt, messageCreatedAt) > 15) {
      return new Response(emptyDataStream, EVENT_STREAM_INIT);
    }

    const restoredStream = createUIMessageStream<ChatMessage>({
      execute: ({ writer }) => {
        writer.write({
          type: "data-appendMessage",
          data: JSON.stringify(mostRecentMessage),
          transient: true,
        });
      },
    });

    return new Response(
      restoredStream.pipeThrough(new JsonToSseTransformStream()),
      EVENT_STREAM_INIT
    );
  }

  return new Response(guardErrors(stream), EVENT_STREAM_INIT);
}
