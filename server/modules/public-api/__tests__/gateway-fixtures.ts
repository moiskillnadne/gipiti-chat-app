/**
 * Answers shaped like the ones the spike recorded from the real gateway
 * (docs/plans/api-keys/spike-findings.md), with the routing object trimmed.
 */
export const GENERATION_ID = "gen_01M9A0SSXS3CVD4J39TTASGRAJ";
export const COST_USD = 0.000_158_53;

const gatewayMetadata = (generationId: string) => ({
  routing: { finalProvider: "alibaba", attempts: [{ provider: "alibaba" }] },
  cost: String(COST_USD),
  marketCost: String(COST_USD),
  surchargeCost: "0",
  gatewayCost: String(COST_USD),
  inferenceCost: String(COST_USD),
  generationId,
});

const usageWithCost = {
  prompt_tokens: 15,
  completion_tokens: 1216,
  total_tokens: 1231,
  cost: COST_USD,
  is_byok: false,
  completion_tokens_details: { reasoning_tokens: 1210 },
  market_cost: COST_USD,
  gateway_cost: COST_USD,
  cost_details: { upstream_inference_cost: 0 },
};

export const CHAT_ANSWER = {
  id: GENERATION_ID,
  object: "chat.completion",
  created: 1_790_000_000,
  model: "alibaba/qwen3.7-flash",
  choices: [
    {
      index: 0,
      finish_reason: "stop",
      message: {
        role: "assistant",
        content: "Привет, друг",
        provider_metadata: { gateway: gatewayMetadata(GENERATION_ID) },
      },
    },
  ],
  usage: usageWithCost,
  generationId: GENERATION_ID,
};

export const RESPONSES_ANSWER = {
  id: GENERATION_ID,
  object: "response",
  status: "completed",
  output: [{ type: "message", content: [{ type: "output_text", text: "Hi" }] }],
  usage: {
    input_tokens: 15,
    output_tokens: 1295,
    total_tokens: 1310,
    output_tokens_details: { reasoning_tokens: 1289 },
  },
  provider_metadata: { gateway: gatewayMetadata(GENERATION_ID) },
};

export const WEB_SEARCH_COST_USD = 0.010_645_975;

/** An OpenAI Responses answer that ran one hosted web search. */
export const WEB_SEARCH_RESPONSES_ANSWER = {
  id: GENERATION_ID,
  object: "response",
  status: "completed",
  output: [
    { type: "reasoning", id: "rs_1", summary: [] },
    {
      type: "web_search_call",
      id: "ws_1",
      status: "completed",
      action: { type: "search", query: "weather" },
    },
    {
      type: "message",
      role: "assistant",
      content: [{ type: "output_text", text: "Sunny" }],
    },
  ],
  usage: { input_tokens: 4779, output_tokens: 120, total_tokens: 4899 },
  provider_metadata: {
    gateway: {
      cost: String(WEB_SEARCH_COST_USD),
      marketCost: String(WEB_SEARCH_COST_USD),
      gatewayCost: String(WEB_SEARCH_COST_USD),
      billableWebSearchCalls: 1,
      generationId: GENERATION_ID,
    },
  },
};

const chatChunk = (delta: object, extra: object = {}) => ({
  id: GENERATION_ID,
  object: "chat.completion.chunk",
  model: "alibaba/qwen3.7-flash",
  choices: [{ index: 0, delta, finish_reason: null }],
  ...extra,
});

export const CHAT_LAST_CHUNK = {
  id: GENERATION_ID,
  object: "chat.completion.chunk",
  choices: [
    {
      index: 0,
      delta: { provider_metadata: { gateway: gatewayMetadata(GENERATION_ID) } },
      finish_reason: "stop",
    },
  ],
  usage: usageWithCost,
  generationId: GENERATION_ID,
};

const dataLine = (value: unknown): string => `data: ${JSON.stringify(value)}`;

/** A chat stream: role chunk, text chunks (one with Cyrillic), cost chunk, DONE. */
export const CHAT_STREAM_EVENTS: string[] = [
  dataLine(chatChunk({ role: "assistant" })),
  dataLine(chatChunk({ content: "При" })),
  ": keep-alive",
  dataLine(chatChunk({ content: "вет, 👋 друг" })),
  dataLine(CHAT_LAST_CHUNK),
  "data: [DONE]",
];

const responseEnvelope = (extra: object = {}) => ({
  id: GENERATION_ID,
  object: "response",
  status: "in_progress",
  ...extra,
});

/** A Responses stream: named events, the cost in `response.completed`. */
export const RESPONSES_STREAM_EVENTS: string[] = [
  `event: response.created\n${dataLine({
    type: "response.created",
    response: responseEnvelope(),
  })}`,
  `event: response.output_text.delta\n${dataLine({
    type: "response.output_text.delta",
    delta: "Hi",
  })}`,
  `event: response.completed\n${dataLine({
    type: "response.completed",
    response: responseEnvelope({
      status: "completed",
      usage: { input_tokens: 15, output_tokens: 1295 },
      provider_metadata: { gateway: gatewayMetadata(GENERATION_ID) },
    }),
  })}`,
];

/** Joins events into SSE bytes with the given line ending. */
export const toSseBytes = (events: string[], newline = "\n"): Uint8Array =>
  new TextEncoder().encode(
    events
      .map((event) => `${event.replaceAll("\n", newline)}${newline}${newline}`)
      .join("")
  );
