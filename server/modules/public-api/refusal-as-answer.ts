import type { RequestShape } from "@/server/modules/public-api/estimate-cost";

/**
 * A refusal as a normal model answer, for a key with "errors as answer" on:
 * chat clients such as Dictator do not show `error.message`, so the reason
 * goes into the text of a 200 answer in the request's shape and mode. Pure:
 * it echoes only the requested model string, never other request content.
 */

/**
 * The refusals a key may ask to have answered as text. Authentication of a
 * key that does not exist, rate limits, validation, model errors and server
 * failures keep their status codes for every key.
 */
export const ANSWERABLE_REFUSAL_CODES = [
  "purchase_required",
  "insufficient_balance",
  "key_spend_limit_reached",
  "api_key_revoked",
  "api_key_expired",
  "api_disabled",
  "email_not_verified",
] as const;

export type AnswerableRefusalCode = (typeof ANSWERABLE_REFUSAL_CODES)[number];

export const isAnswerableRefusal = (
  code: string
): code is AnswerableRefusalCode =>
  (ANSWERABLE_REFUSAL_CODES as readonly string[]).includes(code);

/** The header that lets a script tell a refusal from a real answer. */
export const ERROR_CODE_HEADER = "x-gipiti-error-code";

export type RefusalAnswerInput = {
  shape: RequestShape;
  isStream: boolean;
  /** The model string the client sent, echoed back. */
  model: string;
  text: string;
  /** The `error.code` the refusal would have had. */
  code: string;
  now?: Date;
};

const ZERO_CHAT_USAGE = {
  prompt_tokens: 0,
  completion_tokens: 0,
  total_tokens: 0,
};

const ZERO_RESPONSES_USAGE = {
  input_tokens: 0,
  input_tokens_details: { cached_tokens: 0 },
  output_tokens: 0,
  output_tokens_details: { reasoning_tokens: 0 },
  total_tokens: 0,
};

const toUnixSeconds = (date: Date): number => Math.floor(date.getTime() / 1000);

const encodeSse = (events: readonly string[]): Uint8Array =>
  new TextEncoder().encode(events.join(""));

const dataEvent = (value: unknown): string =>
  `data: ${JSON.stringify(value)}\n\n`;

const namedEvent = (type: string, value: object): string =>
  `event: ${type}\ndata: ${JSON.stringify({ type, ...value })}\n\n`;

const buildHeaders = (contentType: string, code: string): Headers =>
  new Headers({
    "Content-Type": contentType,
    "Cache-Control": "no-store",
    [ERROR_CODE_HEADER]: code,
  });

const jsonAnswer = (body: object, code: string): Response =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: buildHeaders("application/json", code),
  });

const sseAnswer = (events: readonly string[], code: string): Response =>
  new Response(encodeSse(events), {
    status: 200,
    headers: buildHeaders("text/event-stream; charset=utf-8", code),
  });

const buildChatAnswer = ({
  model,
  text,
  code,
  created,
}: RefusalAnswerInput & { created: number }): Response =>
  jsonAnswer(
    {
      id: `chatcmpl-gipiti-${crypto.randomUUID()}`,
      object: "chat.completion",
      created,
      model,
      choices: [
        {
          index: 0,
          message: { role: "assistant", content: text },
          finish_reason: "stop",
          logprobs: null,
        },
      ],
      usage: ZERO_CHAT_USAGE,
    },
    code
  );

const buildChatStream = ({
  model,
  text,
  code,
  created,
}: RefusalAnswerInput & { created: number }): Response => {
  const id = `chatcmpl-gipiti-${crypto.randomUUID()}`;
  const chunk = (delta: object, finishReason: "stop" | null): object => ({
    id,
    object: "chat.completion.chunk",
    created,
    model,
    choices: [{ index: 0, delta, finish_reason: finishReason, logprobs: null }],
  });

  return sseAnswer(
    [
      dataEvent(chunk({ role: "assistant", content: text }, null)),
      dataEvent(chunk({}, "stop")),
      "data: [DONE]\n\n",
    ],
    code
  );
};

type ResponsesParts = {
  responseId: string;
  messageId: string;
  createdAt: number;
  model: string;
  text: string;
};

const buildOutputMessage = ({
  messageId,
  text,
  isDone,
}: {
  messageId: string;
  text: string;
  isDone: boolean;
}): object => ({
  type: "message",
  id: messageId,
  status: isDone ? "completed" : "in_progress",
  role: "assistant",
  content: isDone
    ? [{ type: "output_text", text, annotations: [], logprobs: [] }]
    : [],
});

const buildResponseObject = (
  parts: ResponsesParts,
  status: "in_progress" | "completed"
): object => {
  const isDone = status === "completed";

  return {
    id: parts.responseId,
    object: "response",
    created_at: parts.createdAt,
    status,
    model: parts.model,
    output: isDone
      ? [
          buildOutputMessage({
            messageId: parts.messageId,
            text: parts.text,
            isDone: true,
          }),
        ]
      : [],
    usage: isDone ? ZERO_RESPONSES_USAGE : null,
  };
};

const toResponsesParts = ({
  model,
  text,
  created,
}: RefusalAnswerInput & { created: number }): ResponsesParts => ({
  responseId: `resp-gipiti-${crypto.randomUUID()}`,
  messageId: `msg-gipiti-${crypto.randomUUID()}`,
  createdAt: created,
  model,
  text,
});

const buildResponsesAnswer = (
  input: RefusalAnswerInput & { created: number }
): Response =>
  jsonAnswer(
    buildResponseObject(toResponsesParts(input), "completed"),
    input.code
  );

const buildResponsesStream = (
  input: RefusalAnswerInput & { created: number }
): Response => {
  const parts = toResponsesParts(input);
  const outputPart = { type: "output_text", text: "", annotations: [] };
  const finishedPart = { ...outputPart, text: parts.text };
  const positions = { output_index: 0, content_index: 0 };
  const itemId = { item_id: parts.messageId };
  const payloads: [string, object][] = [
    [
      "response.created",
      { response: buildResponseObject(parts, "in_progress") },
    ],
    [
      "response.in_progress",
      { response: buildResponseObject(parts, "in_progress") },
    ],
    [
      "response.output_item.added",
      {
        output_index: 0,
        item: buildOutputMessage({
          messageId: parts.messageId,
          text: "",
          isDone: false,
        }),
      },
    ],
    [
      "response.content_part.added",
      { ...itemId, ...positions, part: outputPart },
    ],
    [
      "response.output_text.delta",
      { ...itemId, ...positions, delta: parts.text, logprobs: [] },
    ],
    [
      "response.output_text.done",
      { ...itemId, ...positions, text: parts.text, logprobs: [] },
    ],
    [
      "response.content_part.done",
      { ...itemId, ...positions, part: finishedPart },
    ],
    [
      "response.output_item.done",
      {
        output_index: 0,
        item: buildOutputMessage({
          messageId: parts.messageId,
          text: parts.text,
          isDone: true,
        }),
      },
    ],
    [
      "response.completed",
      { response: buildResponseObject(parts, "completed") },
    ],
  ];

  return sseAnswer(
    payloads.map(([type, value], sequenceNumber) =>
      namedEvent(type, { ...value, sequence_number: sequenceNumber })
    ),
    input.code
  );
};

/**
 * The 200 answer for a refusal, in the request's shape and mode: a chat
 * completion (or its SSE chunks and `[DONE]`) or a Responses object (or its
 * event sequence). Zero usage; nothing was generated or charged. The header
 * `x-gipiti-error-code` carries the refusal's code.
 */
export const buildRefusalAnswer = (input: RefusalAnswerInput): Response => {
  const created = toUnixSeconds(input.now ?? new Date());
  const withCreated = { ...input, created };

  if (input.shape === "responses") {
    return input.isStream
      ? buildResponsesStream(withCreated)
      : buildResponsesAnswer(withCreated);
  }

  return input.isStream
    ? buildChatStream(withCreated)
    : buildChatAnswer(withCreated);
};
