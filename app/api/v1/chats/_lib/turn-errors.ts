import { ORPCError } from "@orpc/server";
import { logChatRefused } from "@/app/(chat)/api/chat/_lib/refusal-log";
import { TurnRefusal } from "@/app/(chat)/api/chat/_lib/turn-refusal";
import { EMAIL_BONUS_OFFER_CAUSE } from "@/lib/billing/email-bonus-offer";
import {
  ChatSDKError,
  type ErrorType,
  visibilityBySurface,
} from "@/lib/errors";
import { API_ERROR_BY_TYPE, toApiError } from "@/server/api/_kit/errors";
import { apiError, errorResponse } from "./responses";

export type TurnErrorContext = {
  requestId: string;
  userId?: string;
  chatId?: string;
  /** `android 1.0.1`, or null for a caller that is not the app. */
  client: string | null;
};

type Refusal = {
  type: ErrorType;
  data: Record<string, unknown>;
};

/** What a `ChatSDKError` of the turn says in v1: its type and `data`. */
const describeRefusal = (error: ChatSDKError): Refusal | null => {
  const reason = error instanceof TurnRefusal ? error.reason : undefined;

  switch (error.type) {
    // Another user's chat answers like a missing one.
    case "forbidden":
    case "not_found":
      return {
        type: "not_found",
        data: { reason: reason ?? "chat_not_found" },
      };
    case "conflict":
      return {
        type: "conflict",
        data: { reason: reason ?? "chat_mode_conflict" },
      };
    case "rate_limit":
      return {
        type: "rate_limit",
        data: { reason: reason ?? "too_many_requests" },
      };
    case "quota_exceeded":
      return {
        type: "quota_exceeded",
        data: {
          reason: "insufficient_balance",
          ...(error.cause === EMAIL_BONUS_OFFER_CAUSE
            ? { isEmailBonusOffered: true }
            : {}),
        },
      };
    case "bad_request":
      return { type: "bad_request", data: { reason: "invalid_request" } };
    default:
      return null;
  }
};

/**
 * The v1 answer for whatever a turn, a resume or a stop refused with. Anything
 * unexpected is logged here and answered as a 500 without detail.
 */
export const turnErrorResponse = (
  error: unknown,
  context: TurnErrorContext
): Response => {
  if (error instanceof ORPCError) {
    return errorResponse(toApiError(error), context.requestId);
  }

  const refusal =
    error instanceof ChatSDKError &&
    visibilityBySurface[error.surface] === "response"
      ? describeRefusal(error)
      : null;
  if (!refusal) {
    console.error("[api:v1] chat request failed:", error, context);
    return errorResponse(toApiError(error), context.requestId);
  }

  const { code, status, message } = API_ERROR_BY_TYPE[refusal.type];
  if (refusal.type !== "quota_exceeded") {
    logChatRefused({
      code: `${refusal.type}:chat`,
      status,
      userId: context.userId,
      chatId: context.chatId,
      client: context.client,
    });
  }
  return errorResponse(
    apiError(code, status, message, refusal.data),
    context.requestId
  );
};
