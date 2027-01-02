import { UI_MESSAGE_STREAM_HEADERS } from "ai";
import { z } from "zod";
import { resumeTurn } from "@/app/(chat)/api/chat/_lib/resume-turn";
import { describeClientApp } from "@/server/api/_kit/client-version";
import { requireUserId } from "../../_lib/caller";
import { toV1TurnStream } from "../../_lib/notice-stream";
import { requestIdOf } from "../../_lib/request-id";
import {
  apiError,
  methodNotAllowed,
  noContentResponse,
  streamResponse,
} from "../../_lib/responses";
import {
  type TurnErrorContext,
  turnErrorResponse,
} from "../../_lib/turn-errors";

// A resumed stream follows its producer, which can run for the whole turn.
export const maxDuration = 800;
export const dynamic = "force-dynamic";

const querySchema = z.object({
  chatId: z.string().uuid(),
  afterMessageId: z.string().uuid().optional(),
});

export async function GET(
  request: Request,
  { params }: { params: Promise<{ chatId: string }> }
): Promise<Response> {
  const { chatId } = await params;
  const context: TurnErrorContext = {
    requestId: requestIdOf(request),
    client: describeClientApp(request.headers),
    chatId,
  };

  try {
    const userId = await requireUserId(request, context.requestId);
    context.userId = userId;
    const query = querySchema.safeParse({
      chatId,
      afterMessageId:
        new URL(request.url).searchParams.get("afterMessageId") ?? undefined,
    });
    if (!query.success) {
      throw apiError("BAD_REQUEST", 400, "The request is not valid.", {
        reason: "invalid_request",
      });
    }

    const result = await resumeTurn({
      userId,
      chatId: query.data.chatId,
      afterMessageId: query.data.afterMessageId,
    });
    if (result.status === "stream") {
      return streamResponse(
        toV1TurnStream(result.stream),
        UI_MESSAGE_STREAM_HEADERS,
        context.requestId
      );
    }
    if (result.status === "refused") {
      return turnErrorResponse(result.error, context);
    }
    return noContentResponse(context.requestId);
  } catch (error) {
    return turnErrorResponse(error, context);
  }
}

const reject = methodNotAllowed("GET");

export const HEAD = reject;
export const POST = reject;
export const PUT = reject;
export const PATCH = reject;
export const DELETE = reject;
