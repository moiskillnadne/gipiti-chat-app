import { UI_MESSAGE_STREAM_HEADERS } from "ai";
import { runChatTurn } from "@/app/(chat)/api/chat/_lib/run-chat-turn";
import { TurnRefusal } from "@/app/(chat)/api/chat/_lib/turn-refusal";
import { describeClientApp } from "@/server/api/_kit/client-version";
import { recordUserActivity } from "@/server/http/record-user-activity";
import { requireUserId } from "../../_lib/caller";
import { toV1TurnStream } from "../../_lib/notice-stream";
import { requestIdOf } from "../../_lib/request-id";
import { methodNotAllowed, streamResponse } from "../../_lib/responses";
import { parseTurnRequest } from "../../_lib/turn-body";
import { claimTurn } from "../../_lib/turn-claim";
import {
  type TurnErrorContext,
  turnErrorResponse,
} from "../../_lib/turn-errors";

// The same turn as `POST /api/chat`, with the same limit.
export const maxDuration = 800;
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ chatId: string }> }
): Promise<Response> {
  const startedAt = Date.now();
  const { chatId } = await params;
  const context: TurnErrorContext = {
    requestId: requestIdOf(request),
    client: describeClientApp(request.headers),
    chatId,
  };

  try {
    const userId = await requireUserId(request, context.requestId);
    context.userId = userId;
    const { trigger, turnId, body } = await parseTurnRequest(request, chatId);
    recordUserActivity(userId);

    // Before anything lasting: a turn id runs once.
    const claim = await claimTurn({ userId, chatId: body.id, turnId });
    if (!claim) {
      throw new TurnRefusal("conflict:chat", "turn_already_exists");
    }

    const result = await runChatTurn({
      body,
      userId,
      request,
      startedAt,
      userMessageRule: trigger === "submit" ? "insert_only" : "existing_only",
      onNoModelCall: claim.release,
    });
    if (result.status === "refused") {
      return turnErrorResponse(result.error, context);
    }

    return streamResponse(
      toV1TurnStream(result.stream),
      UI_MESSAGE_STREAM_HEADERS,
      context.requestId
    );
  } catch (error) {
    return turnErrorResponse(error, context);
  }
}

const reject = methodNotAllowed("POST");

export const GET = reject;
export const HEAD = reject;
export const PUT = reject;
export const PATCH = reject;
export const DELETE = reject;
