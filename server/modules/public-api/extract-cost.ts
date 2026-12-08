import { parseUsdAmount } from "@/server/integrations/ai-gateway/parse-usd-amount";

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
 * The billed amount among a field pair: the first of the two that parses to a
 * positive number (a 0 in `gatewayCost` must not hide a real `cost`), else 0
 * when one of them is an explicit zero, else null.
 */
const pickAmount = (billed: unknown, reported: unknown): number | null => {
  const amounts = [parseUsdAmount(billed), parseUsdAmount(reported)];
  const positive = amounts.find((amount) => amount !== null && amount > 0);
  if (positive !== undefined && positive !== null) {
    return positive;
  }

  return amounts.includes(0) ? 0 : null;
};

const findCost = (holders: JsonRecord[]): number | null => {
  const candidates: (number | null)[] = [];
  for (const holder of holders) {
    const gateway = readGatewayMetadata(holder);
    candidates.push(pickAmount(gateway?.gatewayCost, gateway?.cost));
  }
  // The same amounts sit in `usage` next to the token counts.
  for (const holder of holders) {
    if (isRecord(holder.usage)) {
      candidates.push(pickAmount(holder.usage.gateway_cost, holder.usage.cost));
    }
  }
  const positive = candidates.find((cost) => cost !== null && cost > 0);
  if (positive !== undefined) {
    return positive;
  }

  return candidates.includes(0) ? 0 : null;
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
      sanitized: parsed,
      hasChanged: false,
    };
  }

  const costUsd = findCost(collectHolders(parsed));
  const generationId = findGenerationId(parsed, collectHolders(parsed));

  const sanitized = sanitizeRoot(parsed);

  return {
    costUsd,
    generationId,
    sanitized: sanitized.value,
    hasChanged: sanitized.hasChanged,
  };
};
