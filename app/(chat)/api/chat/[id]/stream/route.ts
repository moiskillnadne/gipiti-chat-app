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
import { getMessagesByChatId } from "@/server/modules/chat/queries/get-messages-by-chat-id";
import { convertToUIMessages } from "@/server/modules/chat/to-ui-messages";
import { decideResumeState } from "../../_lib/resume-state";
import { getStreamContext } from "../../_lib/stream-context";

// Matches POST /api/chat: a resumed stream follows its producer, which can run
// for the producer's whole lifetime.
export const maxDuration = 800;

const EVENT_STREAM_INIT = { status: 200, headers: UI_MESSAGE_STREAM_HEADERS };

/**
 * Answers a reconnecting client that named its message (`afterMessageId`) when
 * there is no live stream: one transient `data-resumeState` part and, when the
 * turn finished, one `data-appendMessage` part per assistant message.
 */
const buildResumeStateResponse = async (
  chatId: string,
  afterMessageId: string
): Promise<Response> => {
  let storedMessages: Awaited<ReturnType<typeof getMessagesByChatId>>;
  let latestStream: Awaited<ReturnType<typeof getLatestStreamByChatId>>;
  try {
    // The chat's own messages only: an id of another chat is "not stored".
    [storedMessages, latestStream] = await Promise.all([
      getMessagesByChatId({ id: chatId }),
      getLatestStreamByChatId({ chatId }),
    ]);
  } catch (error) {
    if (error instanceof ChatSDKError) {
      return error.toResponse();
    }
    throw error;
  }

  const { state, messagesToAppend } = decideResumeState(
    storedMessages,
    afterMessageId,
    latestStream?.createdAt ?? null
  );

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
      ? buildResumeStateResponse(chatId, afterMessageId)
      : new ChatSDKError("not_found:chat").toResponse();
  }

  if (chat.userId !== session.user.id) {
    return new ChatSDKError("forbidden:chat").toResponse();
  }

  // No Redis: nothing to resume, only the state to report.
  if (!streamContext) {
    return afterMessageId
      ? buildResumeStateResponse(chatId, afterMessageId)
      : new Response(null, { status: 204 });
  }

  const recentStreamId = (await getLatestStreamByChatId({ chatId }))?.id;

  if (!recentStreamId) {
    if (afterMessageId) {
      return buildResumeStateResponse(chatId, afterMessageId);
    }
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
  let stream: ReadableStream<string> | null | undefined;
  try {
    stream = await streamContext.resumeExistingStream(recentStreamId);
  } catch (error) {
    console.warn(
      "[chat-stream] resumeExistingStream rejected:",
      error instanceof Error ? error.message : error
    );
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
    if (afterMessageId) {
      return buildResumeStateResponse(chatId, afterMessageId);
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
