import { describe, expect, it } from "vitest";

import {
  createStreamUsageReader,
  MAX_BUFFERED_EVENT_BYTES,
} from "@/server/modules/public-api/stream-usage";

import {
  CHAT_STREAM_EVENTS,
  COST_USD,
  GENERATION_ID,
  RESPONSES_STREAM_EVENTS,
  toSseBytes,
} from "./gateway-fixtures";

const decode = (chunks: Uint8Array[]): string => {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const joined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.length;
  }

  return new TextDecoder().decode(joined);
};

/** Runs the reader over `bytes` cut into the given pieces. */
const run = (pieces: Uint8Array[]) => {
  const reader = createStreamUsageReader();
  const output: Uint8Array[] = [];
  for (const piece of pieces) {
    output.push(...reader.push(piece));
  }
  output.push(...reader.end());

  return { text: decode(output), capture: reader.capture() };
};

const splitAt = (bytes: Uint8Array, offset: number): Uint8Array[] => [
  bytes.slice(0, offset),
  bytes.slice(offset),
];

/** The events of an output text, without the blank-line terminators. */
const eventsOf = (text: string): string[] =>
  text.split(EVENT_BREAK).filter((event) => event !== "");

const EVENT_BREAK = /\r?\n\r?\n/;
const COST_FIELD_PATTERN = /provider_metadata|gateway_cost|"cost"|market_cost/;

describe.each([
  { name: "chat completions", events: CHAT_STREAM_EVENTS },
  { name: "responses", events: RESPONSES_STREAM_EVENTS },
])("stream usage reader on a $name stream", ({ events }) => {
  const bytes = toSseBytes(events);

  it("captures the last cost and the generation id", () => {
    // Act
    const { capture } = run([bytes]);

    // Assert
    expect(capture).toEqual({
      costUsd: COST_USD,
      generationId: GENERATION_ID,
      webSearchCalls: null,
      tokenUsage: {
        inputTokens: 15,
        cachedInputTokens: null,
        cacheWriteTokens: null,
      },
    });
  });

  it("removes the gateway's cost fields and nothing else from the stream", () => {
    // Act
    const { text } = run([bytes]);

    // Assert: the cost event is rewritten, all others are byte-identical.
    const original = eventsOf(new TextDecoder().decode(bytes));
    const forwarded = eventsOf(text);
    expect(forwarded).toHaveLength(original.length);
    original.forEach((event, index) => {
      if (COST_FIELD_PATTERN.test(event)) {
        expect(COST_FIELD_PATTERN.test(forwarded[index])).toBe(false);
        expect(forwarded[index]).toContain(GENERATION_ID);
      } else {
        expect(forwarded[index]).toBe(event);
      }
    });
  });

  it("gives the same output and capture however the bytes are cut", () => {
    // Arrange
    const whole = run([bytes]);

    // Act + Assert: one cut at every possible byte offset.
    for (let offset = 0; offset <= bytes.length; offset++) {
      const cut = run(splitAt(bytes, offset));
      expect(cut.text).toBe(whole.text);
      expect(cut.capture).toEqual(whole.capture);
    }
  });

  it("gives the same output when fed one byte at a time", () => {
    // Arrange
    const whole = run([bytes]);
    const singles = Array.from(bytes, (byte) => Uint8Array.of(byte));

    // Act
    const result = run(singles);

    // Assert
    expect(result.text).toBe(whole.text);
    expect(result.capture).toEqual(whole.capture);
  });

  it("handles CRLF line endings", () => {
    // Arrange
    const crlfBytes = toSseBytes(events, "\r\n");

    // Act
    const { text, capture } = run([crlfBytes]);

    // Assert
    expect(capture.costUsd).toBe(COST_USD);
    expect(text).not.toMatch(COST_FIELD_PATTERN);
    expect(text).toContain("\r\n\r\n");
  });
});

describe("stream usage reader details", () => {
  it("keeps an earlier cost when a later event has token counts but no cost", () => {
    // Arrange
    const bytes = toSseBytes([
      `data: ${JSON.stringify({
        id: GENERATION_ID,
        choices: [],
        usage: { prompt_tokens: 10, cost: COST_USD },
      })}`,
      `data: ${JSON.stringify({
        id: GENERATION_ID,
        choices: [],
        usage: { prompt_tokens: 20 },
      })}`,
    ]);

    // Act
    const { capture } = run([bytes]);

    // Assert
    expect(capture.costUsd).toBe(COST_USD);
    expect(capture.tokenUsage.inputTokens).toBe(20);
  });

  it("keeps earlier token counts when a later event has none", () => {
    // Arrange
    const bytes = toSseBytes([
      `data: ${JSON.stringify({
        id: GENERATION_ID,
        choices: [],
        usage: { prompt_tokens: 10, cost: 0.1 },
      })}`,
      `data: ${JSON.stringify({
        id: GENERATION_ID,
        choices: [],
        usage: { cost: COST_USD },
      })}`,
    ]);

    // Act
    const { capture } = run([bytes]);

    // Assert
    expect(capture.tokenUsage.inputTokens).toBe(10);
    expect(capture.costUsd).toBe(COST_USD);
  });

  it("passes events without cost fields through byte for byte, comments and DONE included", () => {
    // Arrange
    const bytes = toSseBytes([
      CHAT_STREAM_EVENTS[1],
      ": keep-alive",
      "data: [DONE]",
    ]);

    // Act
    const { text } = run([bytes]);

    // Assert
    expect(text).toBe(new TextDecoder().decode(bytes));
  });

  it("keeps Cyrillic and emoji intact when a character is cut in half", () => {
    // Arrange
    const bytes = toSseBytes(CHAT_STREAM_EVENTS);
    const emojiIndex = new TextDecoder().decode(bytes).indexOf("👋");
    const byteOffset = new TextEncoder().encode(
      new TextDecoder().decode(bytes).slice(0, emojiIndex)
    ).length;

    // Act: cut inside the 4-byte emoji.
    const { text } = run(splitAt(bytes, byteOffset + 2));

    // Assert
    expect(text).toContain("вет, 👋 друг");
  });

  it("rewrites a final event that has no closing blank line", () => {
    // Arrange
    const last = CHAT_STREAM_EVENTS[4];
    const bytes = new TextEncoder().encode(last);

    // Act
    const { text, capture } = run([bytes]);

    // Assert
    expect(capture.costUsd).toBe(COST_USD);
    expect(text).not.toMatch(COST_FIELD_PATTERN);
  });

  it("forwards an event that is not JSON as it came", () => {
    // Arrange
    const bytes = new TextEncoder().encode(
      'data: {"cost": not json provider_metadata\n\n'
    );

    // Act
    const { text, capture } = run([bytes]);

    // Assert
    expect(text).toBe(new TextDecoder().decode(bytes));
    expect(capture.costUsd).toBeNull();
  });

  it("allows an event up to 24 MB", () => {
    expect(MAX_BUFFERED_EVENT_BYTES).toBe(24 * 1024 * 1024);
  });

  it("drops an oversized event, forwards nothing of it and reports the overflow", () => {
    // Arrange: a complete event first, then one without a blank line past the cap.
    const complete = toSseBytes([CHAT_STREAM_EVENTS[0]]);
    const oversized = new TextEncoder().encode(
      `data: {"cost":"9","pad":"${"x".repeat(MAX_BUFFERED_EVENT_BYTES + 10)}`
    );
    const after = toSseBytes([CHAT_STREAM_EVENTS[4]]);

    // Act
    const reader = createStreamUsageReader();
    const output: Uint8Array[] = [...reader.push(complete)];
    output.push(...reader.push(oversized));
    const isOverflowedAfterPush = reader.isOverflowed();
    output.push(...reader.push(after));
    output.push(...reader.end());
    const text = decode(output);

    // Assert: only the complete event came out; nothing after the overflow.
    expect(isOverflowedAfterPush).toBe(true);
    expect(reader.isOverflowed()).toBe(true);
    expect(text).toBe(new TextDecoder().decode(complete));
    expect(text).not.toContain("xxxx");
    expect(reader.capture().costUsd).toBeNull();
  });

  it("reads a 5 MB event arriving in 16 KB chunks quickly and unchanged", () => {
    // Arrange
    const event = new TextEncoder().encode(
      `data: {"pad":"${"x".repeat(5 * 1024 * 1024)}"}\n\n`
    );
    const reader = createStreamUsageReader();
    const startedAt = performance.now();

    // Act
    const output: Uint8Array[] = [];
    for (let offset = 0; offset < event.length; offset += 16 * 1024) {
      output.push(...reader.push(event.subarray(offset, offset + 16 * 1024)));
    }
    output.push(...reader.end());

    // Assert: one event, byte for byte, in well under a second.
    expect(output).toHaveLength(1);
    expect(output[0].length).toBe(event.length);
    expect(performance.now() - startedAt).toBeLessThan(1000);
    expect(reader.isOverflowed()).toBe(false);
  });

  it("finds a blank line split across chunks at every offset", () => {
    // Arrange
    const events = new TextEncoder().encode("data: a\r\n\r\ndata: b\n\n");

    for (let cut = 1; cut < events.length; cut++) {
      // Act
      const reader = createStreamUsageReader();
      const output = [
        ...reader.push(events.subarray(0, cut)),
        ...reader.push(events.subarray(cut)),
        ...reader.end(),
      ];

      // Assert
      expect(decode(output)).toBe(new TextDecoder().decode(events));
      expect(output.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("does not report an overflow for events that complete", () => {
    // Act
    const reader = createStreamUsageReader();
    reader.push(toSseBytes(CHAT_STREAM_EVENTS));

    // Assert
    expect(reader.isOverflowed()).toBe(false);
  });
});
