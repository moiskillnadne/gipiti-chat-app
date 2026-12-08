import { cancelQuietly } from "@/server/modules/public-api/cancel-quietly";
import type { EstimateReason } from "@/server/modules/public-api/charge-api-usage";
import {
  type ActiveRelay,
  keepAlive,
  logSettled,
  settle,
} from "@/server/modules/public-api/relay-settlement";
import { readWithLimits } from "@/server/modules/public-api/stream-limits";
import { createStreamUsageReader } from "@/server/modules/public-api/stream-usage";

/** Why the pump stopped reading the upstream. */
type StreamEnd =
  | "finished"
  | "upstream_error"
  | "idle"
  | "deadline"
  | "overflow";

/** The budget is charged for these ends when no cost can be found. */
const ESTIMATE_REASON_BY_END: Partial<Record<StreamEnd, EstimateReason>> = {
  idle: "timeout",
  deadline: "timeout",
  overflow: "stream_overflow",
};

/** The ends where this side stops the stream and cancels the upstream. */
const isStoppedHere = (end: StreamEnd): boolean =>
  end === "idle" || end === "deadline" || end === "overflow";

/**
 * A streamed answer: the client gets a stream at once, fed by a pump that
 * reads the gateway to its END whether or not the client is still there (the
 * gateway bills the whole run either way). The pump also ends when the
 * upstream is silent for the idle timeout, when the overall deadline passes,
 * and when one event outgrows the reader's buffer: it then cancels the
 * upstream, closes the client's stream and settles like any other end (the
 * cost in the stream, else the generation lookup by the id of the header or
 * the stream, else the reserved budget). The pump's end triggers the charge;
 * that promise is handed to the platform now, so the function lives until the
 * charge is written.
 */
export const relayStream = (
  upstream: Response,
  context: ActiveRelay
): Response => {
  const reader = upstream.body?.getReader();
  const usageReader = createStreamUsageReader();
  const { idleTimeoutMs, deadlineMs } = context.streamLimits;
  const deadlineAtMs = Date.now() + deadlineMs;
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  let isClientGone = false;

  const stream = new ReadableStream<Uint8Array>({
    start: (streamController) => {
      controller = streamController;
    },
    cancel: () => {
      isClientGone = true;
    },
  });

  const send = (chunks: Uint8Array[]): void => {
    if (isClientGone) {
      return;
    }
    try {
      for (const chunk of chunks) {
        controller?.enqueue(chunk);
      }
    } catch {
      isClientGone = true;
    }
  };

  /** Reads until the upstream ends or a limit is hit; says which. */
  const readUpstream = async (): Promise<StreamEnd> => {
    if (!reader) {
      return "finished";
    }
    for (;;) {
      const read = await readWithLimits({
        reader,
        idleTimeoutMs,
        deadlineAtMs,
      });
      if (read.kind === "done") {
        // What is buffered is the stream's last event.
        send(usageReader.end());

        return "finished";
      }
      if (read.kind !== "chunk") {
        return read.kind;
      }
      send(usageReader.push(read.value));
      if (usageReader.isOverflowed()) {
        return "overflow";
      }
    }
  };

  const pump = async (): Promise<void> => {
    let end: StreamEnd;
    try {
      end = await readUpstream();
    } catch (error) {
      end = "upstream_error";
      console.error("[public-api] upstream stream broke", {
        apiKeyId: context.apiKeyId,
        modelId: context.modelId,
        error: error instanceof Error ? error.name : "unknown error",
      });
    }
    if (isStoppedHere(end)) {
      // Unfinished bytes are dropped, never forwarded: they may carry cost.
      console.error("[public-api] stream stopped", {
        apiKeyId: context.apiKeyId,
        userId: context.userId,
        modelId: context.modelId,
        reason: end,
      });
      await cancelQuietly(reader);
    }

    if (!isClientGone) {
      try {
        if (end === "upstream_error") {
          controller?.error(new Error("upstream stream failed"));
        } else {
          controller?.close();
        }
      } catch {
        // The client left between the check and the call.
      }
    }

    const usage = usageReader.capture();
    const result = await settle(context, usage, ESTIMATE_REASON_BY_END[end]);
    logSettled(context, upstream.status, usage, result);
  };

  // Never rejects: `settle` and the logging below it swallow their errors.
  const pumpDone = pump().catch((error: unknown) => {
    console.error("[public-api] stream settlement failed", {
      apiKeyId: context.apiKeyId,
      error: error instanceof Error ? error.name : "unknown error",
    });
  });
  keepAlive(context, pumpDone);

  const headers = new Headers({
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-store, no-transform",
    "X-Accel-Buffering": "no",
  });
  if (context.upstreamGenerationId) {
    headers.set("x-request-id", context.upstreamGenerationId);
  }

  return new Response(stream, { status: upstream.status, headers });
};
