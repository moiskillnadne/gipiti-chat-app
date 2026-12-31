import {
  createUIMessageStream,
  JsonToSseTransformStream,
  UI_MESSAGE_STREAM_HEADERS,
} from "ai";
import { differenceInSeconds } from "date-fns";
import { z } from "zod";
import { ChatSDKError } from "@/lib/errors";
import type { ChatMessage } from "@/lib/types";
import { auth } from "@/server/modules/auth/next-auth";
import { getMessagesByChatId } from "@/server/modules/chat/queries/get-messages-by-chat-id";
import { resumeTurn } from "../../_lib/resume-turn";
import { getStreamContext } from "../../_lib/stream-context";

// Matches POST /api/chat: a resumed stream follows its producer, which can run
// for the producer's whole lifetime.
export const maxDuration = 800;

const EVENT_STREAM_INIT = { status: 200, headers: UI_MESSAGE_STREAM_HEADERS };

/*
 * For when the generation is streaming during SSR
 * but the resumable stream has concluded at this point.
 */
const replayRecentAnswer = async (
  chatId: string,
  resumeRequestedAt: Date
): Promise<Response> => {
  const emptyDataStream = createUIMessageStream<ChatMessage>({
    // biome-ignore lint/suspicious/noEmptyBlockStatements: "Needs to exist"
    execute: () => {},
  });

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

  const resumeRequestedAt = new Date();

  if (!(getStreamContext() || afterMessageId)) {
    return new Response(null, { status: 204 });
  }

  if (!chatId) {
    return new ChatSDKError("bad_request:api").toResponse();
  }

  const session = await auth();

  if (!session?.user) {
    return new ChatSDKError("unauthorized:chat").toResponse();
  }

  const result = await resumeTurn({
    userId: session.user.id,
    chatId,
    afterMessageId,
  });

  switch (result.status) {
    case "stream":
      return new Response(result.stream, EVENT_STREAM_INIT);
    case "nothing_to_resume":
      return new Response(null, { status: 204 });
    case "no_stream_row":
      return new ChatSDKError("not_found:stream").toResponse();
    case "stream_ended":
      return replayRecentAnswer(chatId, resumeRequestedAt);
    default:
      return result.error.toResponse();
  }
}
