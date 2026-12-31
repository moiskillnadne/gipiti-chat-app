import { createUIMessageStream, JsonToSseTransformStream } from "ai";
import type { ChatMessage } from "@/lib/types";
import { generateUUID } from "@/lib/utils";
import type { TurnSlot } from "@/server/modules/billing/turn-slots";
import type { ChatTurnContext, StreamHandler } from "./context";
import { runImageGeneration } from "./handlers/image-generation";
import { runTextChat } from "./handlers/text-chat";
import { runVideoGeneration } from "./handlers/video-generation";
import { type KeepAlive, startTurnKeepAlive } from "./keepalive";
import { persistAssistantTurn } from "./persist-assistant-turn";
import type { ChatMode } from "./resolve-mode";
import { toStreamErrorCode } from "./stream-error-code";
import type { TurnAbort } from "./turn-abort";
import type { TurnDiagnostics } from "./turn-diagnostics";
import {
  isTurnAborted,
  mediaPersistWaitMs,
  waitForSettlement,
  waitWithTimeout,
} from "./turn-lifecycle";
import { CHAT_TURN_MAX_DURATION_SECONDS } from "./turn-limit";
import { runHoldingTurnSlot } from "./turn-slot";

// Upper bound for waiting on a text turn's billing before persisting it.
const SETTLEMENT_TIMEOUT_MS = 15_000;
// A media turn waits for its handler (download, upload, save, charge) until
// this long before the function deadline, leaving room to persist the message.
// Capped by the deadline, not a short timeout: a video tail can take longer
// than SETTLEMENT_TIMEOUT_MS, and the saved card cannot be corrected later.
const MEDIA_PERSIST_MARGIN_MS = 10_000;

const STREAM_HANDLERS: Record<ChatMode, StreamHandler> = {
  text: runTextChat,
  image: runImageGeneration,
  video: runVideoGeneration,
};

/** What the stream and the turn's catch both read and write. */
export type TurnRunState = {
  /**
   * Set right before the mode handler runs; from then on the handler's own
   * terminal paths release the slot (runHoldingTurnSlot).
   */
  isHandlerStarted: boolean;
  /**
   * Keeps a text or image turn's connection from going idle; cleared on every
   * terminal path (stream end, skipped turn, a throw, the turn's catch).
   */
  keepAlive?: KeepAlive;
  /** Set once the turn is about to stream; logs how and when it ended. */
  diagnostics?: TurnDiagnostics;
};

type TurnStreamOptions = {
  ctx: ChatTurnContext;
  mode: ChatMode;
  slot: TurnSlot;
  turnAbort: TurnAbort;
  startedAt: number;
  state: TurnRunState;
  /** Resolved when the mode handler has returned (or never ran). */
  handlerDone: Promise<void>;
  finishHandler: () => void;
  /** The turn is fully persisted. */
  finishTurn: () => void;
  closeStopWatch: () => void;
  /** The turn was stopped before any model call. */
  onSkipped: () => void;
};

/** The SSE stream of a prepared turn: runs the handler, then persists. */
export const buildTurnSseStream = ({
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
  onSkipped,
}: TurnStreamOptions): ReadableStream<string> => {
  const maxDurationMs = CHAT_TURN_MAX_DURATION_SECONDS * 1000;
  const runHandler = STREAM_HANDLERS[mode];

  const waitForTurnEnd = async (): Promise<boolean> => {
    if (mode === "text") {
      return waitForSettlement(ctx.turnSettlement, SETTLEMENT_TIMEOUT_MS);
    }
    await waitWithTimeout(
      handlerDone,
      mediaPersistWaitMs({
        startedAt,
        maxDurationMs,
        marginMs: MEDIA_PERSIST_MARGIN_MS,
        now: Date.now(),
      })
    );
    return true;
  };

  return createUIMessageStream({
    execute: async ({ writer }) => {
      // Stopped before the handler ran (the stop beat the start of the
      // turn): no model call, no charge, nothing to persist.
      if (turnAbort.signal.aborted) {
        ctx.turnOutcome = "skipped";
        ctx.turnSettlement.resolve();
        finishHandler();
        slot.release();
        onSkipped();
        return;
      }
      try {
        // Send modelId immediately so the client shows the right provider icon.
        writer.write({ type: "data-modelId", data: ctx.model });
        // A resumed stream is read by a client that did not make the POST:
        // this is how it learns which turn its Stop button must name.
        writer.write({
          type: "data-turnId",
          data: ctx.turnId,
          transient: true,
        });
        state.isHandlerStarted = true;
        // The text handler returns while its merged stream still drains, so
        // its keep-alive is cleared when the stream ends (onFinish).
        state.keepAlive = startTurnKeepAlive({
          mode,
          writer,
          maxLifetimeMs: maxDurationMs,
        });
        if (mode === "text") {
          // Ends a turn that runs up to the function limit through the
          // stop path (saved partial, charged once) instead of a kill.
          turnAbort.armDeadline();
        }
        await runHoldingTurnSlot({
          mode,
          ctx,
          slot,
          run: () => runHandler(ctx, writer),
        });
      } catch (error) {
        state.keepAlive?.stop();
        throw error;
      } finally {
        if (mode !== "text") {
          // A media handler is done when it returns.
          state.keepAlive?.stop();
        }
        finishHandler();
      }
    },
    generateId: generateUUID,
    onEnd: async ({ messages, isAborted }) => {
      state.keepAlive?.stop();
      const finishedAt = new Date();
      let isTurnInterrupted = false;
      try {
        // Disconnect cancels the response before streamText's `onAbort`
        // runs (the SDK awaits `onAbort`, but only once it is reached). Text: wait for the
        // turn to be billed (every terminal path of the handler resolves
        // it). Media: wait for the handler to return, so its outcome and
        // final card are known (it may still be saving and charging).
        const isSettled = await waitForTurnEnd();
        if (ctx.turnOutcome === "skipped") {
          return;
        }
        isTurnInterrupted = isTurnAborted({
          isTextTurn: mode === "text",
          isStreamAborted: isAborted,
          turnOutcome: ctx.turnOutcome,
          isSettled,
          hasStopRequest: turnAbort.requestedAt !== undefined,
        });
        await persistAssistantTurn(ctx, messages as ChatMessage[], mode, {
          aborted: isTurnInterrupted,
          stopReason: turnAbort.stopReason,
          // An interrupted answer ends where the user pressed Stop, so it
          // sorts before a message sent right after.
          finishedAt: isTurnInterrupted
            ? (turnAbort.requestedAt ?? finishedAt)
            : finishedAt,
        });
      } finally {
        state.diagnostics?.end({
          outcome: ctx.turnOutcome,
          isAborted: isTurnInterrupted,
          stopReason: turnAbort.stopReason,
          longestSilenceMs: ctx.silenceStats?.longestSilenceMs,
          wouldStall: ctx.silenceStats?.wouldStall || undefined,
          watchdogMode: ctx.silenceStats?.mode,
        });
        closeStopWatch();
        finishTurn();
      }
    },
    // Only a machine code reaches the browser, never the error text.
    onError: (error) => {
      console.error(
        "[chat-stream] turn failed",
        { chatId: ctx.chatId, turnId: ctx.turnId },
        error
      );
      return toStreamErrorCode(error);
    },
  }).pipeThrough(new JsonToSseTransformStream());
};
