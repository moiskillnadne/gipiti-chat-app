/** Token counts of one generation, for the request log; null when absent. */
export type TokenUsage = {
  inputTokens: number | null;
  cachedInputTokens: number | null;
  cacheWriteTokens: number | null;
};

export const EMPTY_TOKEN_USAGE: TokenUsage = {
  inputTokens: null,
  cachedInputTokens: null,
  cacheWriteTokens: null,
};

type JsonRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A count is a finite number of at least 0; anything else is null. */
const readCount = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : null;

const firstCount = (...values: unknown[]): number | null => {
  for (const value of values) {
    const count = readCount(value);
    if (count !== null) {
      return count;
    }
  }

  return null;
};

const readUsageObject = (usage: JsonRecord): TokenUsage => {
  const promptDetails = isRecord(usage.prompt_tokens_details)
    ? usage.prompt_tokens_details
    : {};
  const inputDetails = isRecord(usage.input_tokens_details)
    ? usage.input_tokens_details
    : {};

  return {
    // Chat: `prompt_tokens`; Responses: `input_tokens`.
    inputTokens: firstCount(usage.prompt_tokens, usage.input_tokens),
    cachedInputTokens: firstCount(
      promptDetails.cached_tokens,
      inputDetails.cached_tokens
    ),
    // Chat: `usage.cache_creation_input_tokens`; Responses: in the details.
    cacheWriteTokens: firstCount(
      usage.cache_creation_input_tokens,
      inputDetails.cache_write_tokens
    ),
  };
};

/**
 * The prompt, cached and cache-write token counts of a parsed answer or one
 * stream event of either API shape (`usage` at the top, or under `response`
 * for a Responses stream's terminal event). Reads defensively and returns
 * only numbers.
 */
export const extractTokenUsage = (parsed: unknown): TokenUsage => {
  if (!isRecord(parsed)) {
    return EMPTY_TOKEN_USAGE;
  }
  const candidates = [
    parsed.usage,
    isRecord(parsed.response) ? parsed.response.usage : null,
  ];
  for (const usage of candidates) {
    if (isRecord(usage)) {
      return readUsageObject(usage);
    }
  }

  return EMPTY_TOKEN_USAGE;
};

/** Fields the newer value has win; the rest keep the older value. */
export const mergeTokenUsage = (
  older: TokenUsage,
  newer: TokenUsage
): TokenUsage => ({
  inputTokens: newer.inputTokens ?? older.inputTokens,
  cachedInputTokens: newer.cachedInputTokens ?? older.cachedInputTokens,
  cacheWriteTokens: newer.cacheWriteTokens ?? older.cacheWriteTokens,
});
