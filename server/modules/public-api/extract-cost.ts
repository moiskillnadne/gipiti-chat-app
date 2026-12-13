import {
  highestAmount,
  parseUsdAmount,
  sumPresentAmounts,
} from "@/server/integrations/ai-gateway/parse-usd-amount";
import {
  EMPTY_TOKEN_USAGE,
  extractTokenUsage,
  type TokenUsage,
} from "@/server/modules/public-api/extract-token-usage";

/** The cost fields of `usage` the client never sees (token counts stay). */
const USAGE_COST_FIELDS = [
  "cost",
  "market_cost",
  "gateway_cost",
  "cost_details",
  "is_byok",
  "surcharge_cost",
  "reporting_tag_write_cost",
] as const;

export type ExtractedUsage = {
  /** What the gateway debits, USD; null when the object carries none. */
  costUsd: number | null;
  generationId: string | null;
  /** The gateway's `billableWebSearchCalls`; null when it reports none. */
  webSearchCalls: number | null;
  /** Prompt, cached and cache-write token counts; null fields when absent. */
  tokenUsage: TokenUsage;
  /** The object with the gateway's metadata and cost fields removed. */
  sanitized: unknown;
  /** True when something was removed, so a stream event must be rewritten. */
  hasChanged: boolean;
};

type JsonRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const readString = (value: unknown): string | null =>
  typeof value === "string" && value !== "" ? value : null;

/** `provider_metadata.gateway` of an object, when it has one. */
const readGatewayMetadata = (holder: unknown): JsonRecord | null => {
  if (!isRecord(holder) || !isRecord(holder.provider_metadata)) {
    return null;
  }
  const { gateway } = holder.provider_metadata;

  return isRecord(gateway) ? gateway : null;
};

/**
 * Every object that may hold `provider_metadata.gateway` or `usage`, by shape:
 * the answer itself (Responses), `response` (a Responses stream's terminal
 * event), and each choice's `message` (chat) or `delta` (chat chunk).
 */
const collectHolders = (root: JsonRecord): JsonRecord[] => {
  const holders: JsonRecord[] = [root];
  if (isRecord(root.response)) {
    holders.push(root.response);
  }
  if (Array.isArray(root.choices)) {
    for (const choice of root.choices) {
      if (!isRecord(choice)) {
        continue;
      }
      for (const part of [choice.message, choice.delta]) {
        if (isRecord(part)) {
          holders.push(part);
        }
      }
    }
  }

  return holders;
};

/**
 * What a generation costs the owner is what the gateway debits plus what the
 * provider bills directly, and the answer spreads that over several fields. A
 * BYOK generation (the gateway team's own provider key) reports `cost` and
 * `gatewayCost` as 0, because nothing is debited from the gateway balance, and
 * carries the real amount only in `marketCost` (+ `surchargeCost`) or
 * `upstream_inference_cost`. So the highest of the candidates that are present
 * is billed; for an ordinary generation they are all equal. The chat bills the
 * market cost of a BYOK step the same way (GIPITI-267, `stepGatewayCostUsd` in
 * `app/(chat)/api/chat/_lib/usage.ts`).
 */
const gatewayObjectCost = (gateway: JsonRecord | null): number | null =>
  gateway === null
    ? null
    : highestAmount([
        parseUsdAmount(gateway.gatewayCost),
        parseUsdAmount(gateway.cost),
        sumPresentAmounts([gateway.marketCost, gateway.surchargeCost]),
      ]);

const usageCost = (usage: JsonRecord): number | null => {
  const details = isRecord(usage.cost_details) ? usage.cost_details : {};

  return highestAmount([
    parseUsdAmount(usage.gateway_cost),
    parseUsdAmount(usage.cost),
    sumPresentAmounts([usage.market_cost, usage.surcharge_cost]),
    sumPresentAmounts([details.upstream_inference_cost, usage.gateway_cost]),
  ]);
};

const findCost = (holders: JsonRecord[]): number | null => {
  const candidates: (number | null)[] = [];
  for (const holder of holders) {
    candidates.push(gatewayObjectCost(readGatewayMetadata(holder)));
    // The same amounts sit in `usage` next to the token counts.
    candidates.push(isRecord(holder.usage) ? usageCost(holder.usage) : null);
  }

  return highestAmount(candidates);
};

const findWebSearchCalls = (holders: JsonRecord[]): number | null => {
  for (const holder of holders) {
    const calls = readGatewayMetadata(holder)?.billableWebSearchCalls;
    if (typeof calls === "number" && Number.isFinite(calls) && calls >= 0) {
      return calls;
    }
  }

  return null;
};

const findGenerationId = (
  root: JsonRecord,
  holders: JsonRecord[]
): string | null => {
  for (const holder of holders) {
    const fromMetadata = readString(readGatewayMetadata(holder)?.generationId);
    if (fromMetadata) {
      return fromMetadata;
    }
  }
  const fromField = readString(root.generationId);
  if (fromField) {
    return fromField;
  }
  // `id` is a generation id (`gen_...`) in chat answers and chunks, and in
  // Responses answers and `response.id` of their events.
  for (const candidate of [
    root.id,
    isRecord(root.response) ? root.response.id : null,
  ]) {
    const id = readString(candidate);
    if (id?.startsWith("gen_")) {
      return id;
    }
  }

  return null;
};

const without = (record: JsonRecord, keys: readonly string[]): JsonRecord =>
  Object.fromEntries(
    Object.entries(record).filter(([key]) => !keys.includes(key))
  );

type Sanitized<Value> = { value: Value; hasChanged: boolean };

/** One holder without its gateway metadata and the cost fields of its usage. */
const sanitizeHolder = (holder: JsonRecord): Sanitized<JsonRecord> => {
  let hasChanged = false;
  let value = holder;

  if (readGatewayMetadata(holder) && isRecord(holder.provider_metadata)) {
    const metadata = without(holder.provider_metadata, ["gateway"]);
    hasChanged = true;
    value =
      Object.keys(metadata).length === 0
        ? without(value, ["provider_metadata"])
        : { ...value, provider_metadata: metadata };
  }
  if (isRecord(holder.usage)) {
    const usage = without(holder.usage, USAGE_COST_FIELDS);
    if (Object.keys(usage).length !== Object.keys(holder.usage).length) {
      hasChanged = true;
      value = { ...value, usage };
    }
  }

  return { value, hasChanged };
};

const sanitizeChoice = (choice: unknown): Sanitized<unknown> => {
  if (!isRecord(choice)) {
    return { value: choice, hasChanged: false };
  }
  let value = choice;
  let hasChanged = false;
  for (const part of ["message", "delta"] as const) {
    const holder = choice[part];
    if (isRecord(holder)) {
      const sanitized = sanitizeHolder(holder);
      hasChanged = hasChanged || sanitized.hasChanged;
      value = { ...value, [part]: sanitized.value };
    }
  }

  return { value, hasChanged };
};

const sanitizeRoot = (root: JsonRecord): Sanitized<JsonRecord> => {
  const top = sanitizeHolder(root);
  let { value } = top;
  let { hasChanged } = top;

  if (isRecord(root.response)) {
    const response = sanitizeHolder(root.response);
    hasChanged = hasChanged || response.hasChanged;
    value = { ...value, response: response.value };
  }
  if (Array.isArray(root.choices)) {
    const choices = root.choices.map(sanitizeChoice);
    hasChanged = hasChanged || choices.some((choice) => choice.hasChanged);
    value = { ...value, choices: choices.map((choice) => choice.value) };
  }

  return { value, hasChanged };
};

/**
 * Reads the gateway's cost and generation id out of a parsed answer or one
 * parsed stream event of either API shape, and returns a copy without what
 * the client must not see: `provider_metadata.gateway` (routing internals and
 * our cost) and the cost fields of `usage`. An empty `provider_metadata` goes
 * too. The input is not modified.
 */
export const extractUsage = (parsed: unknown): ExtractedUsage => {
  if (!isRecord(parsed)) {
    return {
      costUsd: null,
      generationId: null,
      webSearchCalls: null,
      tokenUsage: EMPTY_TOKEN_USAGE,
      sanitized: parsed,
      hasChanged: false,
    };
  }

  const holders = collectHolders(parsed);
  const costUsd = findCost(holders);
  const generationId = findGenerationId(parsed, holders);
  const webSearchCalls = findWebSearchCalls(holders);

  const sanitized = sanitizeRoot(parsed);

  return {
    costUsd,
    generationId,
    webSearchCalls,
    tokenUsage: extractTokenUsage(parsed),
    sanitized: sanitized.value,
    hasChanged: sanitized.hasChanged,
  };
};
