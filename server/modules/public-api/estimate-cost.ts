import type { ModelPricing } from "@/server/modules/public-api/model-pricing";
import { effortOnlyReasoningTokens } from "@/server/modules/public-api/reasoning-estimate";
import {
  findUnsupportedInput,
  type WebSearchRule,
} from "@/server/modules/public-api/validate-request-body";

export type RequestShape = "chat" | "responses";

/** What the client did not cap, a request may generate this much. */
export const DEFAULT_MAX_OUTPUT_TOKENS = 16_384;
/** Below this many output tokens a request is not worth sending. */
export const MIN_OUTPUT_TOKENS = 256;
export const MAX_CHOICES = 8;
/**
 * An image part (inline or remote) is priced by a flat amount, not by the
 * length of its URL: a high-detail image of any size is billed by tiles, and
 * a remote one is fetched by the gateway so its size is unknown here.
 */
export const TOKENS_PER_IMAGE = 3000;
const BYTES_PER_TOKEN = 3;
const IMAGE_PART_TYPES = new Set(["image_url", "input_image"]);
const IMAGE_URL_PATTERN = /^(?:data:image\/|https?:\/\/)/i;

/** The most hosted web searches one request may run. */
export const WEB_SEARCH_MAX_CALLS = 3;
/**
 * The pages one search feeds back as input, in tokens, priced at the model's
 * highest input price (probes saw 4.7k to 8.7k).
 */
export const WEB_SEARCH_CONTEXT_TOKENS = 24_000;

/** Extra searches are kept only while this many output tokens remain. */
export const WEB_SEARCH_MIN_ANSWER_TOKENS = 1024;

/** Smaller than any real number of tokens; absorbs float noise in `floor`. */
const AFFORDABLE_EPSILON = 1e-6;

export type CostEstimate = {
  shape: RequestShape;
  inputTokens: number;
  /** What the client asked for, null when it asked for nothing. */
  requestedOutputTokens: number | null;
  /** The reasoning budget the client asked for, 0 when it asked for none. */
  reasoningBudgetTokens: number;
  /**
   * Output tokens per completion added for reasoning asked by effort only on
   * a provider that counts it on top of the cap. Not lowered with the cap: it
   * must fit the balance, or the request is refused.
   */
  effortReasoningTokens: number;
  /** Completions priced (`n` of a chat request, 1 otherwise). */
  choiceCount: number;
  /** Hosted web search: the most calls and the price of one; null without it. */
  webSearch: { maxCalls: number; usdPerCall: number } | null;
  /** Worst case at the requested (or default) cap, provider USD. */
  wantedUsd: number;
  /** Worst case at `MIN_OUTPUT_TOKENS`, provider USD. */
  minimumUsd: number;
};

export type EstimateResult =
  | { kind: "ok"; estimate: CostEstimate }
  | { kind: "invalid"; message: string; param: string; toolType?: string };

/**
 * Which API shape a body is. A route that serves one shape decides; the
 * Cursor route serves both: an `input` field and no `messages` is Responses.
 */
export const detectShape = (
  body: Record<string, unknown>,
  allowedShapes: readonly RequestShape[]
): RequestShape => {
  if (allowedShapes.length === 1) {
    return allowedShapes[0];
  }

  return "input" in body && !("messages" in body) ? "responses" : "chat";
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The URL string of an image part's `image_url`, whichever way it is shaped. */
const readImageUrl = (imageUrl: unknown): string | null => {
  if (typeof imageUrl === "string") {
    return imageUrl;
  }

  return isRecord(imageUrl) && typeof imageUrl.url === "string"
    ? imageUrl.url
    : null;
};

/**
 * Copies a JSON value with the URL of every image part emptied and counts
 * those parts. Only a part typed `image_url` / `input_image` whose URL is an
 * inline image (`data:image/`) or a remote one (`http(s)`) is flat-priced:
 * every other string, whatever it starts with, stays in the copy and is
 * counted by its length, so a caller cannot shrink the estimate by making
 * text, a file or audio look like an image.
 */
const stripImageUrls = (
  value: unknown,
  counter: { images: number }
): unknown => {
  if (Array.isArray(value)) {
    return value.map((item) => stripImageUrls(item, counter));
  }
  if (!isRecord(value)) {
    return value;
  }
  const isImagePart =
    typeof value.type === "string" &&
    IMAGE_PART_TYPES.has(value.type) &&
    IMAGE_URL_PATTERN.test(readImageUrl(value.image_url) ?? "");
  if (isImagePart) {
    counter.images += 1;
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [
      key,
      isImagePart && key === "image_url" ? "" : stripImageUrls(child, counter),
    ])
  );
};

/**
 * A deliberate over-estimate of the input in tokens: the UTF-8 size of the
 * body divided by 3 (English text is about 4 bytes a token, Russian and code
 * are denser), plus `TOKENS_PER_IMAGE` for every image part.
 */
export const estimateInputTokens = (body: Record<string, unknown>): number => {
  const counter = { images: 0 };
  const serialised = JSON.stringify(stripImageUrls(body, counter));
  const bytes = new TextEncoder().encode(serialised).byteLength;

  return Math.ceil(bytes / BYTES_PER_TOKEN) + counter.images * TOKENS_PER_IMAGE;
};

const isPositiveInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value > 0;

/**
 * Every field that caps the output, on every route and for both shapes: the
 * gateway may read any of them whatever the route, so all are validated and
 * the lowest wins.
 */
export const OUTPUT_CAP_FIELDS = [
  "max_completion_tokens",
  "max_tokens",
  "max_output_tokens",
] as const;

/** Where a client may ask for a reasoning budget: `[object, field]`. */
export const REASONING_BUDGET_PATHS = [
  ["reasoning", "max_tokens"],
  ["thinking", "budget_tokens"],
  ["thinking", "budgetTokens"],
] as const;

type ReadResult =
  | { kind: "ok"; tokens: number | null }
  | { kind: "invalid"; param: string };

const readLowestCap = (body: Record<string, unknown>): ReadResult => {
  let lowest: number | null = null;
  for (const field of OUTPUT_CAP_FIELDS) {
    const value = body[field];
    if (value === undefined || value === null) {
      continue;
    }
    if (!isPositiveInteger(value)) {
      return { kind: "invalid", param: field };
    }
    lowest = lowest === null ? value : Math.min(lowest, value);
  }

  return { kind: "ok", tokens: lowest };
};

/** The highest reasoning budget the client asked for; null when none. */
const readReasoningBudget = (body: Record<string, unknown>): ReadResult => {
  let highest: number | null = null;
  for (const [container, field] of REASONING_BUDGET_PATHS) {
    const holder = body[container];
    const value = isRecord(holder) ? holder[field] : undefined;
    if (value === undefined || value === null) {
      continue;
    }
    if (!isPositiveInteger(value)) {
      return { kind: "invalid", param: `${container}.${field}` };
    }
    highest = highest === null ? value : Math.max(highest, value);
  }

  return { kind: "ok", tokens: highest };
};

/**
 * `n` of a request: 1..8 on the chat shape, only 1 on Responses (which has no
 * `n`). Null when it is not acceptable.
 */
const readChoiceCount = (
  body: Record<string, unknown>,
  shape: RequestShape
): number | null => {
  if (body.n === undefined || body.n === null) {
    return 1;
  }
  const maxChoices = shape === "chat" ? MAX_CHOICES : 1;

  return Number.isInteger(body.n) &&
    (body.n as number) >= 1 &&
    (body.n as number) <= maxChoices
    ? (body.n as number)
    : null;
};

/**
 * The output tokens one completion is priced at: its cap plus the reasoning
 * budget, which the gateway may bill on top and which never exceeds the cap.
 */
const pricedOutputTokens = (cap: number, reasoningBudget: number): number =>
  cap + Math.min(reasoningBudget, cap);

const invalidPositiveInteger = (param: string): EstimateResult => ({
  kind: "invalid",
  param,
  message: `\`${param}\` должно быть положительным целым числом. / \`${param}\` must be a positive integer.`,
});

const hasWebSearchTool = (body: Record<string, unknown>): boolean =>
  Array.isArray(body.tools) &&
  body.tools.some((tool) => isRecord(tool) && tool.type === "web_search");

/** The cap on searches from `max_tool_calls`; null when it is not acceptable. */
const readWebSearchMaxCalls = (
  body: Record<string, unknown>
): number | null => {
  const value = body.max_tool_calls;
  if (value === undefined || value === null) {
    return WEB_SEARCH_MAX_CALLS;
  }

  return isPositiveInteger(value)
    ? Math.min(value, WEB_SEARCH_MAX_CALLS)
    : null;
};

/** The USD one search may cost: the call fee plus its pages as input. */
const webSearchUsdPerCall = (
  pricing: ModelPricing,
  callFeeUsd: number
): number =>
  callFeeUsd + WEB_SEARCH_CONTEXT_TOKENS * pricing.maxInputUsdPerToken;

const searchesUsd = (
  webSearch: CostEstimate["webSearch"],
  calls: number
): number => (webSearch ? calls * webSearch.usdPerCall : 0);

/**
 * What a request may cost at the most, before anything is sent: the input at
 * the model's highest price plus the output cap (the client's, or the default)
 * and the reasoning budget it asked for, times the number of completions, at
 * the highest output price. Inputs that cannot be priced are refused.
 */
export const estimateRequestCost = ({
  body,
  shape,
  pricing,
  gatewayModelId,
  webSearch: webSearchRule = "wrong_route",
}: {
  body: Record<string, unknown>;
  shape: RequestShape;
  pricing: ModelPricing;
  /** The gateway's id of the model: its provider decides how reasoning counts. */
  gatewayModelId: string;
  /** The route, the model and its price let a `web_search` tool through. */
  webSearch?: WebSearchRule;
}): EstimateResult => {
  const unsupported = findUnsupportedInput(body, shape, {
    webSearch: webSearchRule,
  });
  if (unsupported) {
    return { kind: "invalid", ...unsupported };
  }
  const requested = readLowestCap(body);
  if (requested.kind === "invalid") {
    return invalidPositiveInteger(requested.param);
  }
  const reasoning = readReasoningBudget(body);
  if (reasoning.kind === "invalid") {
    return invalidPositiveInteger(reasoning.param);
  }
  const choiceCount = readChoiceCount(body, shape);
  if (choiceCount === null) {
    return {
      kind: "invalid",
      param: "n",
      message:
        shape === "chat"
          ? `\`n\` должно быть целым числом от 1 до ${MAX_CHOICES}. / \`n\` must be an integer from 1 to ${MAX_CHOICES}.`
          : "`n` для этого запроса может быть только 1. / `n` can only be 1 for this request.",
    };
  }

  let webSearch: CostEstimate["webSearch"] = null;
  if (
    webSearchRule === "allowed" &&
    pricing.webSearchUsdPerCall !== null &&
    hasWebSearchTool(body)
  ) {
    const maxCalls = readWebSearchMaxCalls(body);
    if (maxCalls === null) {
      return {
        kind: "invalid",
        param: "max_tool_calls",
        message:
          "`max_tool_calls` должно быть положительным целым числом. / `max_tool_calls` must be a positive integer.",
      };
    }
    webSearch = {
      maxCalls,
      usdPerCall: webSearchUsdPerCall(pricing, pricing.webSearchUsdPerCall),
    };
  }

  const inputTokens = estimateInputTokens(body);
  const inputUsd = inputTokens * pricing.maxInputUsdPerToken;
  const outputCap = requested.tokens ?? DEFAULT_MAX_OUTPUT_TOKENS;
  const reasoningBudget = reasoning.tokens ?? 0;
  const effortReasoningTokens =
    reasoning.tokens === null
      ? effortOnlyReasoningTokens(body, gatewayModelId)
      : 0;
  const outputUsdPerToken = choiceCount * pricing.maxOutputUsdPerToken;

  return {
    kind: "ok",
    estimate: {
      shape,
      inputTokens,
      requestedOutputTokens: requested.tokens,
      reasoningBudgetTokens: reasoningBudget,
      effortReasoningTokens,
      choiceCount,
      webSearch,
      wantedUsd:
        inputUsd +
        searchesUsd(webSearch, webSearch?.maxCalls ?? 0) +
        (pricedOutputTokens(outputCap, reasoningBudget) +
          effortReasoningTokens) *
          outputUsdPerToken,
      minimumUsd:
        inputUsd +
        searchesUsd(webSearch, 1) +
        (pricedOutputTokens(MIN_OUTPUT_TOKENS, reasoningBudget) +
          effortReasoningTokens) *
          outputUsdPerToken,
    },
  };
};

/**
 * How many web searches the reserved budget pays for, after the input and the
 * smallest output: between 1 and the request's cap (0 without web search).
 * One search is always kept: if it does not fit, the output check refuses.
 */
export const affordableSearchCalls = ({
  budgetUsd,
  estimate,
  pricing,
}: {
  budgetUsd: number;
  estimate: CostEstimate;
  pricing: ModelPricing;
}): number => {
  const { webSearch } = estimate;
  if (!webSearch) {
    return 0;
  }
  // Searches beyond the first are kept only while a real answer still fits:
  // a reasoning model with a tiny cap would end empty after paying for them.
  const wantedAnswerTokens = Math.min(
    estimate.requestedOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
    WEB_SEARCH_MIN_ANSWER_TOKENS
  );
  for (let calls = webSearch.maxCalls; calls > 1; calls--) {
    const answerTokens = affordableOutputTokens({
      budgetUsd,
      estimate,
      pricing,
      searchCalls: calls,
    });
    if (answerTokens >= wantedAnswerTokens) {
      return calls;
    }
  }

  return 1;
};

/**
 * How many output tokens (per completion) the reserved budget pays for: the
 * highest cap whose price with the reasoning budget (itself lowered to the
 * cap) still fits, after the input and the `searchCalls` kept.
 */
export const affordableOutputTokens = ({
  budgetUsd,
  estimate,
  pricing,
  searchCalls = 0,
}: {
  budgetUsd: number;
  estimate: CostEstimate;
  pricing: ModelPricing;
  /** The searches kept (`affordableSearchCalls`); 0 without web search. */
  searchCalls?: number;
}): number => {
  const outputBudgetUsd =
    budgetUsd -
    estimate.inputTokens * pricing.maxInputUsdPerToken -
    searchesUsd(estimate.webSearch, searchCalls);
  const totalTokens = Math.max(
    0,
    Math.floor(
      outputBudgetUsd / (estimate.choiceCount * pricing.maxOutputUsdPerToken) +
        AFFORDABLE_EPSILON
    ) - estimate.effortReasoningTokens
  );
  const reasoning = estimate.reasoningBudgetTokens;
  // Cap + min(reasoning, cap) <= totalTokens: a small budget leaves the cap
  // the rest, a large one is lowered with the cap and the two split evenly.
  const isReasoningSmall = totalTokens >= 2 * reasoning;

  return isReasoningSmall
    ? totalTokens - reasoning
    : Math.floor(totalTokens / 2);
};

/** The cap to send upstream: what was asked for, lowered to what is affordable. */
export const resolveOutputCap = ({
  estimate,
  affordableTokens,
}: {
  estimate: CostEstimate;
  affordableTokens: number;
}): number =>
  Math.min(
    estimate.requestedOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
    affordableTokens
  );
