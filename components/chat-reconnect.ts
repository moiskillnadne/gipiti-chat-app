import type { ChatErrorKind } from "@/components/chat-error-view";
import { isInterruptedMessage } from "@/lib/messages/interrupted";
import type { ChatMessage } from "@/lib/types";

/**
 * Where a reconnect loop comes from: a turn whose connection dropped while it
 * was read, a chat opened on a user message with no answer, or a send that got
 * no response at all (the server may or may not have taken it).
 */
export type ReconnectSource = "lost_turn" | "mount" | "send_check";

/** What a response message says about how its turn ended. */
export type TurnEndMarks = {
  /** The message carries the "stopped" mark (user, time limit, stalled model). */
  isInterrupted: boolean;
  /** A media turn: image and video turns send no `finish` chunk at all. */
  hasMediaCard: boolean;
  /** A media card is still `generating`: the turn was cut mid-way. */
  hasOpenMediaCard: boolean;
};

export const NO_TURN_END_MARKS: TurnEndMarks = {
  isInterrupted: false,
  hasMediaCard: false,
  hasOpenMediaCard: false,
};

export const describeTurnEnd = (message: ChatMessage): TurnEndMarks => {
  const mediaCards = message.parts.flatMap((part) =>
    part.type === "data-mediaGeneration" ? [part.data.status] : []
  );
  return {
    isInterrupted: isInterruptedMessage(message),
    hasMediaCard: mediaCards.length > 0,
    hasOpenMediaCard: mediaCards.includes("generating"),
  };
};

export type ReconnectCheckInput = {
  /** Null when the request ended without an error. */
  errorKind: ChatErrorKind | null;
  /** The user pressed Stop. */
  isAbort: boolean;
  /** `finishReason` of the response: set by the `finish` chunk of a text turn. */
  finishReason: string | undefined;
  turnEnd: TurnEndMarks;
};

/**
 * Whether a request that ended should be followed by a reconnect: the server
 * took the turn and the stream then ended without the turn ending.
 *
 * - an error: only `connection_lost` (a `TypeError` after the server took the
 *   turn). A `ChatSDKError`, an HTTP error, an `error` chunk (`stream`: the turn
 *   is over on the server) and the rest are not a lost connection;
 * - no error: the body just ended. A text turn ends with a `finish` chunk, so
 *   `finishReason` is set; a stopped one carries the interrupted mark; an image
 *   or video turn has neither and ends on a card that is not `generating`.
 *   Everything else was cut.
 */
export const decideReconnect = ({
  errorKind,
  isAbort,
  finishReason,
  turnEnd,
}: ReconnectCheckInput): boolean => {
  if (isAbort) {
    return false;
  }
  if (errorKind !== null) {
    return errorKind === "connection_lost";
  }
  if (finishReason !== undefined || turnEnd.isInterrupted) {
    return false;
  }
  return !turnEnd.hasMediaCard || turnEnd.hasOpenMediaCard;
};

/** What a replayed stream (the resumed read) came back with. */
export type ReplayOutcome = {
  errorKind: ChatErrorKind | null;
  isAbort: boolean;
  finishReason: string | undefined;
  turnEnd: TurnEndMarks;
  /** The server answered with a turn state instead of a stream (it ended meanwhile). */
  sawTurnState: boolean;
};

/**
 * - `answered`: the replay reached its end (a finish, a stopped turn's mark, a
 *   finished media card);
 * - `stream_error`: an `error` chunk: the turn failed on the server, nothing
 *   to reconnect to;
 * - `lost`: cut again, empty, or failed: the loop asks again;
 * - `aborted`: the user or a cancel.
 */
export type ReplayVerdict = "answered" | "stream_error" | "lost" | "aborted";

export const evaluateReplay = ({
  errorKind,
  isAbort,
  finishReason,
  turnEnd,
  sawTurnState,
}: ReplayOutcome): ReplayVerdict => {
  if (isAbort) {
    return "aborted";
  }
  if (errorKind === "stream") {
    return "stream_error";
  }
  if (errorKind !== null || sawTurnState) {
    return "lost";
  }
  const isComplete =
    finishReason !== undefined ||
    turnEnd.isInterrupted ||
    (turnEnd.hasMediaCard && !turnEnd.hasOpenMediaCard);
  return isComplete ? "answered" : "lost";
};

/** How a reconnect loop ended. */
export type LoopOutcome =
  | "answered_finished"
  | "answered_replay"
  | "abandoned"
  | "send_not_stored"
  | "given_up"
  | "outdated"
  | "refused"
  | "refused_unauthorized"
  | "stopped_unknown_turn"
  | "stopped"
  | "cancelled"
  | "stream_error"
  | "unmounted";

export type LoopOutcomePlan = {
  /** A row under the last message: the retryable one or the connection one. */
  row:
    | "no_answer"
    | "connection_lost"
    | "outdated"
    | "unauthorized"
    | "http"
    | null;
  /** The failed send was provably not stored: take it back. */
  shouldTakeSendBack: boolean;
  /** Refresh history and balance (the server may have charged the turn). */
  shouldSettleTurn: boolean;
};

/** What the screen does for each way a loop ends. */
export const describeLoopOutcome = (
  outcome: LoopOutcome,
  source: ReconnectSource
): LoopOutcomePlan => {
  const plan = (
    row: LoopOutcomePlan["row"] = null,
    shouldTakeSendBack = false,
    shouldSettleTurn = true
  ): LoopOutcomePlan => ({ row, shouldTakeSendBack, shouldSettleTurn });
  switch (outcome) {
    case "abandoned":
      return plan("no_answer");
    case "send_not_stored":
      return plan(null, true);
    case "given_up":
      return plan("connection_lost");
    case "outdated":
      return plan("outdated");
    case "refused":
      return plan("http");
    case "refused_unauthorized":
      return plan("unauthorized");
    case "stopped_unknown_turn":
      // Stop could not tell the server which turn: it will go on, say so.
      return plan("connection_lost");
    case "stopped":
      // The state of a stopped check is unknown: say so.
      return plan(source === "send_check" ? "connection_lost" : null);
    case "unmounted":
      return plan(null, false, false);
    default:
      return plan();
  }
};

export type TurnSettlementDecision =
  | { action: "skip" }
  | { action: "finish"; isChatNewAgain: boolean };

/**
 * What `onFinish` does about the end-of-turn work. While a loop holds the turn
 * (a check on a send, a reconnect) the loop's end does it, once, with the right
 * "chat is new again" value.
 */
export const decideTurnSettlement = ({
  isLoopActive,
  wasFirstSendUndone,
}: {
  isLoopActive: boolean;
  wasFirstSendUndone: boolean;
}): TurnSettlementDecision =>
  isLoopActive
    ? { action: "skip" }
    : { action: "finish", isChatNewAgain: wasFirstSendUndone };
