import { after } from "next/server";
import type { PostRequestBody } from "../schema";
import { refuseForBalance } from "./enforce-balance";
import { prepareChatTurn } from "./prepare-chat-turn";
import {
  type ChatMode,
  resolveChatMode,
  resolveRequestedModel,
} from "./resolve-mode";
import { resolveTurnModel, type TurnModel } from "./resolve-turn-model";
import { createTurnStream } from "./resumable-turn-stream";
import { watchChatStop } from "./stop-signal";
import { getStreamContext } from "./stream-context";
import { createTurnAbort } from "./turn-abort";
import { startTurnDiagnostics } from "./turn-diagnostics";
import { waitWithTimeout } from "./turn-lifecycle";
import { CHAT_TURN_MAX_DURATION_SECONDS } from "./turn-limit";
import { acquireChatTurnSlot, enforceChatRateLimit } from "./turn-slot";
import { buildTurnSseStream, type TurnRunState } from "./turn-stream";
import type { UserMessageRule } from "./user-message-rule";

// Upper bound for keeping the function alive for the stop watcher's cleanup.
const STOP_WATCH_CLEANUP_TIMEOUT_MS = 5000;
// The stop watcher unregisters itself this long after the function deadline,
// in case the turn never reached its cleanup.
const STOP_WATCH_LIFETIME_MARGIN_MS = 30_000;

export type ChatTurnRequest = {
  body: PostRequestBody;
  userId: string;
  /** Read for geolocation, the client's abort signal and nothing else. */
  request: Request;
  /** When the route received the request; the turn's deadlines count from it. */
  startedAt: number;
  userMessageRule?: UserMessageRule;
  /**
   * The turn ended without a model call (refused, or stopped before it began).
   * Never rejects.
   */
  onNoModelCall?: () => Promise<void>;
};

export type ChatTurnResult =
  /** The AI SDK's SSE stream of the turn. */
  | { status: "streaming"; stream: ReadableStream<string> }
  /** No turn: `error` is a `ChatSDKError` unless something broke. */
  | { status: "refused"; error: unknown };

/**
 * One chat turn of `userId`, from the rate limit to the answer stream. Both
 * the website's `POST /api/chat` and API v1 call it; each words a refusal in
 * its own error format. The caller's route needs `maxDuration` equal to
 * `CHAT_TURN_MAX_DURATION_SECONDS`.
 */
export const runChatTurn = async ({
  body,
  userId,
  request,
  startedAt,
  userMessageRule,
  onNoModelCall = () => Promise.resolve(),
}: ChatTurnRequest): Promise<ChatTurnResult> => {
  const maxDurationMs = CHAT_TURN_MAX_DURATION_SECONDS * 1000;
  const turnAbort = createTurnAbort({ startedAt, maxDurationMs });

  // Rate limit, then hold one of the user's turn slots for this mode until the
  // turn's charge is written: the balance gate below then sees the previous
  // turn's charge. Both reject with 429 before anything is saved.
  // The model comes between the two: a chat answers on the model it is bound
  // to, and the slot is taken for that model's mode.
  let turnModel: TurnModel;
  let mode: ChatMode;
  let slot: Awaited<ReturnType<typeof acquireChatTurnSlot>>;
  try {
    await enforceChatRateLimit(userId);
    turnModel = await resolveTurnModel({
      chatId: body.id,
      userId,
      requestedModelId: resolveRequestedModel(body.selectedChatModel),
    });
    mode = resolveChatMode(turnModel.modelId);
    slot = await acquireChatTurnSlot({ userId, mode, ttlMs: maxDurationMs });
  } catch (error) {
    await onNoModelCall();
    return { status: "refused", error };
  }
  // Keeps the function alive for a release that lands after the response.
  after(() => waitWithTimeout(slot.whenReleased, maxDurationMs));
  const state: TurnRunState = { isHandlerStarted: false };

  let stopWatch: ReturnType<typeof watchChatStop> | undefined;
  // Resolved when the stop watcher is cleaned up (or there was none).
  const { promise: stopWatchClosed, resolve: markStopWatchClosed } =
    Promise.withResolvers<void>();
  // Cleanup talks to Redis and must never hold up the stream or the error
  // response: start it, and let `after()` keep the function alive for it.
  const closeStopWatch = () => {
    if (!stopWatch) {
      markStopWatchClosed();
      return;
    }
    stopWatch().finally(markStopWatchClosed);
  };
  // Resolved when the turn is fully persisted (or failed before streaming).
  const { promise: turnDone, resolve: finishTurn } =
    Promise.withResolvers<void>();
  // Resolved when the mode handler has returned (or never ran). A cancelled
  // response runs onFinish while a media handler is still saving and charging.
  const { promise: handlerDone, resolve: finishHandler } =
    Promise.withResolvers<void>();

  try {
    // Wrap with resumable-stream so the GET /stream endpoint can replay
    // in-flight chunks via Redis pub/sub when the client reconnects. Falls back
    // to a bare stream when REDIS_URL is missing (getStreamContext returns
    // null) or when the library does not start the stream in time
    // (createTurnStream).
    const streamContext = getStreamContext();

    // With resumable streams the client may drop and reconnect without meaning
    // to stop, so only an explicit stop aborts. Without them there is nothing
    // to reconnect to: a dropped connection means the user left, stop too.
    const abortWhenClientLeaves = () => {
      if (request.signal.aborted) {
        turnAbort.requestAbort();
      } else {
        request.signal.addEventListener("abort", turnAbort.requestAbort, {
          once: true,
        });
      }
    };
    if (!streamContext) {
      abortWhenClientLeaves();
    }

    const ctx = await prepareChatTurn(body, userId, request, {
      turnAbort,
      turnModel,
      userMessageRule,
    });

    // The force timer must outlive the persist-time wait for billing (a hung
    // tool is only settled by it): it ends with the settlement, not before.
    ctx.turnSettlement.promise.finally(() => turnAbort.dispose());

    // Balance is enforced after the user message is saved so the client never
    // 404s on a freshly created chat.
    const insufficientBalance = await refuseForBalance(ctx);
    if (insufficientBalance) {
      // No provider call was made: nothing to charge, free the slot now.
      slot.release();
      await onNoModelCall();
      return { status: "refused", error: insufficientBalance };
    }

    state.diagnostics = startTurnDiagnostics({
      fields: {
        chatId: ctx.chatId,
        turnId: ctx.turnId,
        model: ctx.model,
        mode,
      },
      startedAt,
      maxDurationMs,
    });

    // Every mode can be stopped. Not awaited: subscribing to the stop channel
    // must not delay the first token (the early-stop check inside still covers
    // a stop that already landed).
    stopWatch = watchChatStop({
      userId: ctx.userId,
      chatId: ctx.chatId,
      turnId: ctx.turnId,
      onStop: turnAbort.requestAbort,
      maxLifetimeMs: maxDurationMs + STOP_WATCH_LIFETIME_MARGIN_MS,
    });
    after(() =>
      waitWithTimeout(stopWatchClosed, STOP_WATCH_CLEANUP_TIMEOUT_MS)
    );
    if (mode !== "text") {
      // Nothing bills these turns through the settlement; do not wait for it.
      ctx.turnSettlement.resolve();
    }

    // Without resumable streams nothing else keeps the function alive after
    // the client disconnects, but an aborted turn still has to be settled
    // (charged) and persisted in onFinish.
    const keepAliveUntilSettled = () => {
      after(() => turnDone);
      if (mode !== "text") {
        // The charge tail of a media handler must not be cut off by a
        // response that was cancelled under it.
        after(() => handlerDone);
      }
      // Uncapped on purpose: `maxDuration` bounds it, and a stopped turn must
      // be charged even when persisting did not wait for it.
      after(() => ctx.turnSettlement.promise);
    };
    if (!streamContext) {
      keepAliveUntilSettled();
    }

    const buildSseStream = () =>
      buildTurnSseStream({
        ctx,
        mode,
        slot,
        turnAbort,
        startedAt,
        state,
        handlerDone,
        finishHandler,
        finishTurn,
        closeStopWatch,
        onSkipped: () => {
          onNoModelCall();
        },
      });

    // `createNewResumableStream` (2.2.x API) sets the sentinel to "1" via SET,
    // unlike the older `resumableStream` which uses INCR. INCR conflicts with
    // the GET endpoint's `resumeExistingStream` that uses GET to check state,
    // so the explicit new/resume split is more correct.
    if (!streamContext) {
      return { status: "streaming", stream: buildSseStream() };
    }
    const turnStream = await createTurnStream({
      streamContext,
      streamId: ctx.streamId,
      makeStream: buildSseStream,
      logContext: { chatId: ctx.chatId, turnId: ctx.turnId },
      // Redis did not answer in time: the turn streams bare, so it behaves
      // as without Redis (a dropped connection means stop). Registered
      // before the stream is built, because its producer starts at once.
      onFallback: () => {
        abortWhenClientLeaves();
        keepAliveUntilSettled();
      },
    });
    return { status: "streaming", stream: turnStream.stream };
  } catch (error) {
    state.keepAlive?.stop();
    state.diagnostics?.end({ outcome: "failed", isAborted: false });
    turnAbort.dispose();
    closeStopWatch();
    finishHandler();
    finishTurn();
    // Failed before the handler ran (no provider call): free the slot. Once it
    // ran, the handler's terminal paths release it after the charge.
    if (!state.isHandlerStarted) {
      slot.release();
      await onNoModelCall();
    }
    return { status: "refused", error };
  }
};
