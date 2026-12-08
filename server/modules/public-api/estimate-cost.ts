import type { ModelPricing } from "@/server/modules/public-api/model-pricing";

export type RequestShape = "chat" | "responses";

/** What the client did not cap, a request may generate this much. */
export const DEFAULT_MAX_OUTPUT_TOKENS = 16_384;
/** Below this many output tokens a request is not worth sending. */
export const MIN_OUTPUT_TOKENS = 256;
export const MAX_CHOICES = 8;
/** An image is priced by its size class, not by the length of its base64. */
export const TOKENS_PER_DATA_URL = 2000;
const BYTES_PER_TOKEN = 3;
const DATA_URL_MARKER = "[data-url]";
const DATA_URL_PATTERN = /^data:[^,]{0,200},/i;

/** Smaller than any real number of tokens; absorbs float noise in `floor`. */
const AFFORDABLE_EPSILON = 1e-6;

export type CostEstimate = {
  shape: RequestShape;
  inputTokens: number;
  /** What the client asked for, null when it asked for nothing. */
  requestedOutputTokens: number | null;
  /** Completions priced (`n` of a chat request, 1 otherwise). */
  choiceCount: number;
  /** Worst case at the requested (or default) cap, provider USD. */
  wantedUsd: number;
  /** Worst case at `MIN_OUTPUT_TOKENS`, provider USD. */
  minimumUsd: number;
};

export type EstimateResult =
  | { kind: "ok"; estimate: CostEstimate }
  | { kind: "invalid"; message: string; param: string };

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

/**
 * A deliberate over-estimate of the input in tokens: the UTF-8 size of the
 * body divided by 3 (English text is about 4 bytes a token, Russian and code
 * are denser), plus a flat charge for every `data:` URL, which is replaced by
 * a marker first so its base64 does not count as text.
 */
export const estimateInputTokens = (body: Record<string, unknown>): number => {
  let dataUrlCount = 0;
  const serialised = JSON.stringify(body, (_key, value: unknown) => {
    if (typeof value === "string" && DATA_URL_PATTERN.test(value)) {
      dataUrlCount += 1;

      return DATA_URL_MARKER;
    }

    return value;
  });
  const bytes = new TextEncoder().encode(serialised).byteLength;

  return (
    Math.ceil(bytes / BYTES_PER_TOKEN) + dataUrlCount * TOKENS_PER_DATA_URL
  );
};

const isPositiveInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value > 0;

/** The field names that cap the output of a shape, in order of precedence. */
export const OUTPUT_CAP_FIELDS: Record<RequestShape, readonly string[]> = {
  chat: ["max_completion_tokens", "max_tokens"],
  responses: ["max_output_tokens"],
};

const readRequestedOutputTokens = (
  body: Record<string, unknown>,
  shape: RequestShape
):
  | { kind: "ok"; tokens: number | null }
  | { kind: "invalid"; param: string } => {
  let lowest: number | null = null;
  for (const field of OUTPUT_CAP_FIELDS[shape]) {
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

const readChoiceCount = (
  body: Record<string, unknown>,
  shape: RequestShape
): number | null => {
  if (shape !== "chat" || body.n === undefined || body.n === null) {
    return 1;
  }

  return Number.isInteger(body.n) &&
    (body.n as number) >= 1 &&
    (body.n as number) <= MAX_CHOICES
    ? (body.n as number)
    : null;
};

/**
 * What a request may cost at the most, before anything is sent: the input at
 * the model's highest price plus the output cap (the client's, or the default)
 * times the number of completions at the highest output price.
 */
export const estimateRequestCost = ({
  body,
  shape,
  pricing,
}: {
  body: Record<string, unknown>;
  shape: RequestShape;
  pricing: ModelPricing;
}): EstimateResult => {
  const requested = readRequestedOutputTokens(body, shape);
  if (requested.kind === "invalid") {
    return {
      kind: "invalid",
      param: requested.param,
      message: `\`${requested.param}\` должно быть положительным целым числом. / \`${requested.param}\` must be a positive integer.`,
    };
  }
  const choiceCount = readChoiceCount(body, shape);
  if (choiceCount === null) {
    return {
      kind: "invalid",
      param: "n",
      message: `\`n\` должно быть целым числом от 1 до ${MAX_CHOICES}. / \`n\` must be an integer from 1 to ${MAX_CHOICES}.`,
    };
  }

  const inputTokens = estimateInputTokens(body);
  const inputUsd = inputTokens * pricing.maxInputUsdPerToken;
  const outputCap = requested.tokens ?? DEFAULT_MAX_OUTPUT_TOKENS;

  return {
    kind: "ok",
    estimate: {
      shape,
      inputTokens,
      requestedOutputTokens: requested.tokens,
      choiceCount,
      wantedUsd:
        inputUsd + outputCap * choiceCount * pricing.maxOutputUsdPerToken,
      minimumUsd:
        inputUsd +
        MIN_OUTPUT_TOKENS * choiceCount * pricing.maxOutputUsdPerToken,
    },
  };
};

/** How many output tokens (per completion) the reserved budget pays for. */
export const affordableOutputTokens = ({
  budgetUsd,
  estimate,
  pricing,
}: {
  budgetUsd: number;
  estimate: CostEstimate;
  pricing: ModelPricing;
}): number => {
  const outputBudgetUsd =
    budgetUsd - estimate.inputTokens * pricing.maxInputUsdPerToken;

  return Math.max(
    0,
    Math.floor(
      outputBudgetUsd / (estimate.choiceCount * pricing.maxOutputUsdPerToken) +
        AFFORDABLE_EPSILON
    )
  );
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
