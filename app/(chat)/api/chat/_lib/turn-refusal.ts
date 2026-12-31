import { ChatSDKError, type ErrorCode } from "@/lib/errors";

/** Why a turn was refused, where the error's code alone does not tell. */
export type TurnRefusalReason =
  | "chat_not_found"
  | "message_not_found"
  | "message_not_last"
  | "message_already_sent"
  | "turn_already_exists"
  | "too_many_requests"
  | "too_many_turns";

/**
 * A `ChatSDKError` that names its reason. The website answers it like any
 * other; API v1 sends the reason as `data.reason`.
 */
export class TurnRefusal extends ChatSDKError {
  readonly reason: TurnRefusalReason;

  constructor(
    errorCode: ErrorCode,
    reason: TurnRefusalReason,
    customMessage?: string
  ) {
    super(errorCode, undefined, customMessage);
    this.reason = reason;
  }
}
