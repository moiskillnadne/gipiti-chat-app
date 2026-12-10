import { describe, expect, it } from "vitest";

import type { RequestShape } from "@/server/modules/public-api/estimate-cost";
import {
  ANSWERABLE_REFUSAL_CODES,
  buildRefusalAnswer,
  isAnswerableRefusal,
} from "@/server/modules/public-api/refusal-as-answer";

const NOW = new Date("2026-12-09T10:00:00.000Z");
const CREATED = 1_796_810_400;
const TEXT = "Недостаточно средств.\n\nInsufficient balance.";
const CODE = "insufficient_balance";
const CHAT_ID_PATTERN = /^chatcmpl-gipiti-[0-9a-f-]{36}$/;

type SseEvent = { event: string | null; data: string };

const buildAnswer = (shape: RequestShape, isStream: boolean): Response =>
  buildRefusalAnswer({
    shape,
    isStream,
    model: "sonnet-5.5",
    text: TEXT,
    code: CODE,
    now: NOW,
  });

/** Splits SSE bytes into events; a blank line ends one. */
const parseSse = (body: string): SseEvent[] =>
  body
    .split("\n\n")
    .filter((block) => block.trim() !== "")
    .map((block) => {
      const lines = block.split("\n");
      const eventLine = lines.find((line) => line.startsWith("event: "));
      const dataLine = lines.find((line) => line.startsWith("data: "));

      return {
        event: eventLine ? eventLine.slice("event: ".length) : null,
        data: dataLine ? dataLine.slice("data: ".length) : "",
      };
    });

describe("buildRefusalAnswer for the chat shape", () => {
  it("answers a plain chat.completion with the text, a stop and zero usage", async () => {
    // Act
    const response = buildAnswer("chat", false);
    const body = await response.json();

    // Assert
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/json");
    expect(body).toMatchObject({
      object: "chat.completion",
      created: CREATED,
      model: "sonnet-5.5",
      choices: [
        {
          index: 0,
          message: { role: "assistant", content: TEXT },
          finish_reason: "stop",
          logprobs: null,
        },
      ],
      usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
    });
    expect(body.id).toMatch(CHAT_ID_PATTERN);
  });

  it("streams a role-and-content chunk, a stop chunk and [DONE]", async () => {
    // Act
    const response = buildAnswer("chat", true);
    const events = parseSse(await response.text());

    // Assert
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    expect(events.map((event) => event.data).at(-1)).toBe("[DONE]");
    const [first, second] = events.slice(0, 2).map((e) => JSON.parse(e.data));
    expect(first.object).toBe("chat.completion.chunk");
    expect(first.choices[0].delta).toEqual({
      role: "assistant",
      content: TEXT,
    });
    expect(first.choices[0].finish_reason).toBeNull();
    expect(second.choices[0].delta).toEqual({});
    expect(second.choices[0].finish_reason).toBe("stop");
    expect(second.id).toBe(first.id);
    expect(first.model).toBe("sonnet-5.5");
    expect(events).toHaveLength(3);
  });
});

describe("buildRefusalAnswer for the Responses shape", () => {
  it("answers a completed response with one output_text message", async () => {
    // Act
    const response = buildAnswer("responses", false);
    const body = await response.json();

    // Assert
    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      object: "response",
      status: "completed",
      model: "sonnet-5.5",
      created_at: CREATED,
      output: [
        {
          type: "message",
          status: "completed",
          role: "assistant",
          content: [{ type: "output_text", text: TEXT, annotations: [] }],
        },
      ],
      usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
    });
    expect(body.id.startsWith("resp-gipiti-")).toBe(true);
    expect(body.output[0].id.startsWith("msg-gipiti-")).toBe(true);
  });

  it("streams the event sequence with numbered events and the text in one delta", async () => {
    // Act
    const response = buildAnswer("responses", true);
    const events = parseSse(await response.text());

    // Assert
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    expect(events.map((event) => event.event)).toEqual([
      "response.created",
      "response.in_progress",
      "response.output_item.added",
      "response.content_part.added",
      "response.output_text.delta",
      "response.output_text.done",
      "response.content_part.done",
      "response.output_item.done",
      "response.completed",
    ]);
    const payloads = events.map((event) => JSON.parse(event.data));
    expect(payloads.map((payload) => payload.type)).toEqual(
      events.map((event) => event.event)
    );
    expect(payloads.map((payload) => payload.sequence_number)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8,
    ]);
    expect(payloads[4].delta).toBe(TEXT);
    expect(payloads[5].text).toBe(TEXT);
    const completed = payloads[8].response;
    expect(completed.status).toBe("completed");
    expect(completed.output[0].content[0].text).toBe(TEXT);
    expect(payloads[0].response.id).toBe(completed.id);
    expect(payloads[2].item.id).toBe(payloads[4].item_id);
  });
});

describe("every answer", () => {
  it.each([
    ["chat", false],
    ["chat", true],
    ["responses", false],
    ["responses", true],
  ] as const)(
    "is uncached and carries the code of the refusal (%s, stream %s)",
    (shape, isStream) => {
      // Act
      const { headers, status } = buildAnswer(shape, isStream);

      // Assert
      expect(status).toBe(200);
      expect(headers.get("cache-control")).toBe("no-store");
      expect(headers.get("x-gipiti-error-code")).toBe(CODE);
      expect(headers.get("access-control-allow-origin")).toBeNull();
    }
  );

  it("echoes the model string and nothing else of the request", async () => {
    // Act
    const response = buildRefusalAnswer({
      shape: "chat",
      isStream: false,
      model: "some/model-id",
      text: TEXT,
      code: CODE,
    });

    // Assert
    expect(Object.keys(await response.json()).sort()).toEqual([
      "choices",
      "created",
      "id",
      "model",
      "object",
      "usage",
    ]);
  });

  it("gives a new id every time", async () => {
    // Act
    const first = await buildAnswer("chat", false).json();
    const second = await buildAnswer("chat", false).json();

    // Assert
    expect(first.id).not.toBe(second.id);
  });
});

describe("isAnswerableRefusal", () => {
  it.each(ANSWERABLE_REFUSAL_CODES)("accepts %s", (code) => {
    expect(isAnswerableRefusal(code)).toBe(true);
  });

  it.each([
    "invalid_api_key",
    "rate_limit_exceeded",
    "concurrency_limit_exceeded",
    "invalid_request",
    "model_not_found",
    "service_unavailable",
    "internal_error",
  ])("refuses %s", (code) => {
    expect(isAnswerableRefusal(code)).toBe(false);
  });
});
