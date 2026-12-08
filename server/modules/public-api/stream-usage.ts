import { extractUsage } from "@/server/modules/public-api/extract-cost";

/** One buffered event may not grow past this: a malformed stream is flushed. */
export const MAX_BUFFERED_EVENT_BYTES = 1024 * 1024;

const TERMINATOR_PATTERN = /(\r?\n){0,2}$/;
const LINE_BREAK_PATTERN = /\r?\n/;
const LEADING_SPACE_PATTERN = /^ /;

const NEWLINE = 10;
const CARRIAGE_RETURN = 13;
const TAIL_BYTES = 3;

/** An event whose text has none of these cannot hold the fields. */
const COST_MARKERS = ["provider_metadata", '"cost"', "gateway_cost"] as const;
const GENERATION_ID_MARKER = "gen_";

export type StreamCapture = {
  /** The last cost seen, USD; null when no event carried one. */
  costUsd: number | null;
  /** The first generation id seen. */
  generationId: string | null;
};

export type StreamUsageReader = {
  /** Feed an upstream chunk; returns the bytes to send on (possibly none). */
  push: (chunk: Uint8Array) => Uint8Array[];
  /** The upstream ended: flush what is buffered. */
  end: () => Uint8Array[];
  capture: () => StreamCapture;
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
 * `MAX_BUFFERED_EVENT_BYTES` is flushed as it is (and the rest of that event
 * is forwarded raw) so a malformed stream cannot exhaust memory.
 */
export const createStreamUsageReader = (): StreamUsageReader => {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const captured: StreamCapture = { costUsd: null, generationId: null };
  let buffer: Uint8Array = new Uint8Array(0);
  let scanFrom = 0;
  /** Set after an oversized event was flushed: raw until its blank line. */
  let isRawUntilEventEnd = false;
  let rawTail: Uint8Array = new Uint8Array(0);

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

  const drainEvents = (): Uint8Array[] => {
    const output: Uint8Array[] = [];
    for (;;) {
      const end = findEventEnd(buffer, scanFrom);
      if (end === -1) {
        // A blank line may straddle the next chunk: rescan the last bytes.
        scanFrom = Math.max(0, buffer.length - TAIL_BYTES);
        break;
      }
      output.push(rewriteEvent(buffer.subarray(0, end)));
      buffer = buffer.subarray(end);
      scanFrom = 0;
    }

    if (buffer.length > MAX_BUFFERED_EVENT_BYTES) {
      output.push(buffer);
      rawTail = buffer.slice(Math.max(0, buffer.length - TAIL_BYTES));
      buffer = new Uint8Array(0);
      scanFrom = 0;
      isRawUntilEventEnd = true;
    }

    return output;
  };

  const push = (chunk: Uint8Array): Uint8Array[] => {
    if (!isRawUntilEventEnd) {
      buffer = concatenate(buffer, chunk);

      return drainEvents();
    }

    const searched = concatenate(rawTail, chunk);
    const end = findEventEnd(searched, 0);
    if (end === -1) {
      rawTail = searched.slice(Math.max(0, searched.length - TAIL_BYTES));

      return [chunk];
    }
    // The blank line ends the oversized event: forward through it raw, then
    // resume normal reading with what follows.
    const rawLength = end - rawTail.length;
    isRawUntilEventEnd = false;
    rawTail = new Uint8Array(0);
    const output: Uint8Array[] = [chunk.subarray(0, rawLength)];
    buffer = chunk.subarray(rawLength);
    scanFrom = 0;

    return [...output, ...drainEvents()];
  };

  const end = (): Uint8Array[] => {
    if (buffer.length === 0) {
      return [];
    }
    const rest = buffer;
    buffer = new Uint8Array(0);

    return [rewriteEvent(rest)];
  };

  return { push, end, capture: () => ({ ...captured }) };
};
