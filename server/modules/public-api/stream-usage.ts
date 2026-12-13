import { extractUsage } from "@/server/modules/public-api/extract-cost";
import {
  EMPTY_TOKEN_USAGE,
  mergeTokenUsage,
  type TokenUsage,
} from "@/server/modules/public-api/extract-token-usage";

/**
 * One buffered event may not grow past this. The cap is generous because a
 * single legitimate event can carry a whole image or tool result; an event
 * that still overflows ends the stream (see `isOverflowed`).
 */
export const MAX_BUFFERED_EVENT_BYTES = 24 * 1024 * 1024;

const TERMINATOR_PATTERN = /(\r?\n){0,2}$/;
const LINE_BREAK_PATTERN = /\r?\n/;
const LEADING_SPACE_PATTERN = /^ /;

const NEWLINE = 10;
const CARRIAGE_RETURN = 13;
const TAIL_BYTES = 3;

/** An event whose text has none of these cannot hold the fields. */
const COST_MARKERS = [
  "provider_metadata",
  '"cost"',
  "gateway_cost",
  '"prompt_tokens"',
  '"input_tokens"',
] as const;
const GENERATION_ID_MARKER = "gen_";

export type StreamCapture = {
  /** The last cost seen, USD; null when no event carried one. */
  costUsd: number | null;
  /** The first generation id seen. */
  generationId: string | null;
  /** The gateway's `billableWebSearchCalls`; null when no event had it. */
  webSearchCalls: number | null;
  /** The latest token counts seen; null fields when no event had them. */
  tokenUsage: TokenUsage;
};

export type StreamUsageReader = {
  /** Feed an upstream chunk; returns the bytes to send on (possibly none). */
  push: (chunk: Uint8Array) => Uint8Array[];
  /** The upstream ended: flush what is buffered. */
  end: () => Uint8Array[];
  capture: () => StreamCapture;
  /**
   * True once one event outgrew `MAX_BUFFERED_EVENT_BYTES`. The reader then
   * drops the oversized bytes and returns nothing more: unparsed gateway
   * bytes may carry cost fields, so they must never reach the client. The
   * caller ends the client's stream, cancels the upstream and settles from
   * the generation id.
   */
  isOverflowed: () => boolean;
};

/** Index just after the first blank line at or after `from`, or -1. */
const findEventEnd = (bytes: Uint8Array, from: number): number => {
  for (let index = from; index < bytes.length; index++) {
    if (bytes[index] === NEWLINE && bytes[index + 1] === NEWLINE) {
      return index + 2;
    }
    if (
      bytes[index] === CARRIAGE_RETURN &&
      bytes[index + 1] === NEWLINE &&
      bytes[index + 2] === CARRIAGE_RETURN &&
      bytes[index + 3] === NEWLINE
    ) {
      return index + 4;
    }
  }

  return -1;
};

const concatenate = (left: Uint8Array, right: Uint8Array): Uint8Array => {
  if (left.length === 0) {
    return right;
  }
  const joined = new Uint8Array(left.length + right.length);
  joined.set(left, 0);
  joined.set(right, left.length);

  return joined;
};

const splitTerminator = (
  eventText: string
): { body: string; terminator: string } => {
  const match = eventText.match(TERMINATOR_PATTERN);
  const terminator = match?.[0] ?? "";

  return {
    body: eventText.slice(0, eventText.length - terminator.length),
    terminator,
  };
};

/**
 * A pass-through of an SSE stream that works on bytes. It cuts the stream into
 * events at blank lines and forwards every event byte for byte, except one
 * that carries the gateway's cost: that one is parsed, its cost and
 * generation id are captured, and it goes on without the gateway's metadata
 * and cost fields as one `data:` line. `[DONE]`, comments and keep-alives are
 * not touched. An event that is not JSON is forwarded as it came.
 *
 * Events are decoded only when complete, so a multi-byte character split
 * across chunks is safe. A single event buffered past
 * `MAX_BUFFERED_EVENT_BYTES` is dropped, not forwarded, and the reader reports
 * `isOverflowed()` so a malformed stream cannot exhaust memory or leak fields.
 */
export const createStreamUsageReader = (): StreamUsageReader => {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const captured: StreamCapture = {
    costUsd: null,
    generationId: null,
    webSearchCalls: null,
    tokenUsage: EMPTY_TOKEN_USAGE,
  };
  /** The chunks of the event being read, not yet joined. */
  let pending: Uint8Array[] = [];
  let pendingLength = 0;
  /** The last bytes of `pending`: a blank line may straddle two chunks. */
  let tail: Uint8Array = new Uint8Array(0);
  let isOverflowedState = false;

  const mightCarryFields = (text: string): boolean =>
    COST_MARKERS.some((marker) => text.includes(marker)) ||
    (captured.generationId === null && text.includes(GENERATION_ID_MARKER));

  const rewriteEvent = (eventBytes: Uint8Array): Uint8Array => {
    const text = decoder.decode(eventBytes);
    if (!mightCarryFields(text)) {
      return eventBytes;
    }
    const { body, terminator } = splitTerminator(text);
    const lines = body.split(LINE_BREAK_PATTERN);
    const dataLines = lines.filter((line) => line.startsWith("data:"));
    if (dataLines.length === 0) {
      return eventBytes;
    }
    const payload = dataLines
      .map((line) =>
        line.slice("data:".length).replace(LEADING_SPACE_PATTERN, "")
      )
      .join("\n");
    if (payload.trim() === "[DONE]") {
      return eventBytes;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(payload);
    } catch {
      return eventBytes;
    }

    const usage = extractUsage(parsed);
    if (usage.costUsd !== null) {
      captured.costUsd = usage.costUsd;
    }
    captured.generationId ??= usage.generationId;
    if (usage.webSearchCalls !== null) {
      captured.webSearchCalls = usage.webSearchCalls;
    }
    captured.tokenUsage = mergeTokenUsage(
      captured.tokenUsage,
      usage.tokenUsage
    );
    if (!usage.hasChanged) {
      return eventBytes;
    }

    const newline = text.includes("\r\n") ? "\r\n" : "\n";
    const rebuilt: string[] = [];
    let isDataWritten = false;
    for (const line of lines) {
      if (!line.startsWith("data:")) {
        rebuilt.push(line);
      } else if (!isDataWritten) {
        rebuilt.push(`data: ${JSON.stringify(usage.sanitized)}`);
        isDataWritten = true;
      }
    }

    return encoder.encode(`${rebuilt.join(newline)}${terminator}`);
  };

  const takePending = (lastPart: Uint8Array): Uint8Array => {
    const joined = new Uint8Array(pendingLength + lastPart.length);
    let offset = 0;
    for (const part of [...pending, lastPart]) {
      joined.set(part, offset);
      offset += part.length;
    }
    pending = [];
    pendingLength = 0;
    tail = new Uint8Array(0);

    return joined;
  };

  /**
   * Chunks are only collected until a blank line shows up, and only the new
   * chunk (with the last bytes before it) is scanned, so a long event costs
   * one join, not one per chunk.
   */
  const push = (chunk: Uint8Array): Uint8Array[] => {
    const output: Uint8Array[] = [];
    let rest = chunk;
    while (rest.length > 0 && !isOverflowedState) {
      const scanned = concatenate(tail, rest);
      const end = findEventEnd(scanned, 0);
      if (end === -1) {
        pending.push(rest);
        pendingLength += rest.length;
        tail = scanned.slice(Math.max(0, scanned.length - TAIL_BYTES));
        if (pendingLength > MAX_BUFFERED_EVENT_BYTES) {
          pending = [];
          pendingLength = 0;
          tail = new Uint8Array(0);
          isOverflowedState = true;
        }
        break;
      }
      const cut = end - tail.length;
      output.push(rewriteEvent(takePending(rest.subarray(0, cut))));
      rest = rest.subarray(cut);
    }

    return output;
  };

  const end = (): Uint8Array[] => {
    if (isOverflowedState || pendingLength === 0) {
      return [];
    }

    return [rewriteEvent(takePending(new Uint8Array(0)))];
  };

  return {
    push,
    end,
    capture: () => ({ ...captured }),
    isOverflowed: () => isOverflowedState,
  };
};
