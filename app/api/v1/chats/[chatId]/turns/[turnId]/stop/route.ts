import { z } from "zod";
import { stopTurn } from "@/app/(chat)/api/chat/_lib/stop-turn";
import { describeClientApp } from "@/server/api/_kit/client-version";
import { requireUserId } from "../../../../_lib/caller";
import { requestIdOf } from "../../../../_lib/request-id";
import {
  apiError,
  methodNotAllowed,
  noContentResponse,
} from "../../../../_lib/responses";
import {
  type TurnErrorContext,
  turnErrorResponse,
} from "../../../../_lib/turn-errors";

export const dynamic = "force-dynamic";

const paramsSchema = z.object({
  chatId: z.string().uuid(),
  turnId: z.string().uuid(),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ chatId: string; turnId: string }> }
): Promise<Response> {
  const rawParams = await params;
  const context: TurnErrorContext = {
    requestId: requestIdOf(request),
    client: describeClientApp(request.headers),
    chatId: rawParams.chatId,
  };

  try {
    const userId = await requireUserId(request, context.requestId);
    context.userId = userId;
    const parsed = paramsSchema.safeParse(rawParams);
    if (!parsed.success) {
      throw apiError("BAD_REQUEST", 400, "The request is not valid.", {
        reason: "invalid_request",
      });
    }

    const refusal = await stopTurn({ userId, ...parsed.data });
    return refusal
      ? turnErrorResponse(refusal, context)
      : noContentResponse(context.requestId);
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
