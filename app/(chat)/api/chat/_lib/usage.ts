import type { LanguageModelUsage } from "ai";
import type { ModelCatalog } from "tokenlens/core";
import { fetchModels } from "tokenlens/fetch";
import { getUsage } from "tokenlens/helpers";
import type { ImageGenerationUsageAccumulator } from "@/lib/ai/tools/generate-image";
import { readLookupModelText } from "@/lib/ai/tools/lookup-model-output";
import type { AppUsage } from "@/lib/usage";
import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";

const CATALOG_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
// The turn's charge waits for the catalog. It is ~2.4 MB and only a fallback
// price list, so a slow models.dev is given up on.
export const CATALOG_FETCH_TIMEOUT_MS = 10_000;
// After a failure no turn waits for models.dev again for this long.
export const CATALOG_RETRY_AFTER_MS = 5 * 60 * 1000;

// Module-scoped in-memory cache shared across requests on the same instance.
// The catalog (~2.4MB from models.dev) exceeds the 2MB per-entry limit of the
// Next.js data cache (`unstable_cache`/`use cache`), so it cannot be persisted
// there — attempting to do so throws "items over 2MB can not be cached" and
// breaks the onEnd charging flow. An in-memory cache sidesteps that limit.
let cachedCatalog: ModelCatalog | undefined;
let catalogFetchedAt = 0;
let catalogFailedAt = 0;
let inflightCatalogFetch: Promise<ModelCatalog | undefined> | undefined;

/**
 * Fetch the catalog from the network and refresh the module-scoped cache. On
 * failure, the last successful catalog is served (or undefined if none yet) so
 * tokenlens helpers fall back to their bundled defaultCatalog.
 */
async function fetchAndCacheCatalog(): Promise<ModelCatalog | undefined> {
  try {
    const catalog = await fetchModels({
      signal: AbortSignal.timeout(CATALOG_FETCH_TIMEOUT_MS),
    });
    cachedCatalog = catalog;
    catalogFetchedAt = Date.now();
    return catalog;
  } catch (err) {
    catalogFailedAt = Date.now();
    console.warn(
      "TokenLens: catalog fetch failed, using cached or default catalog",
      err
    );
    return cachedCatalog;
  } finally {
    inflightCatalogFetch = undefined;
  }
}

/**
 * Fetch the TokenLens model catalog (cached 24h in memory). Concurrent refreshes
 * are coalesced into a single network call, and a stale catalog is served if a
 * refresh fails. Returns undefined only when no catalog has ever been fetched
 * successfully, so TokenLens helpers fall back to their bundled default catalog.
 */
export async function getTokenlensCatalog(): Promise<ModelCatalog | undefined> {
  const isFresh =
    cachedCatalog !== undefined &&
    Date.now() - catalogFetchedAt < CATALOG_TTL_MS;

  const isBackingOff = Date.now() - catalogFailedAt < CATALOG_RETRY_AFTER_MS;

  if (isFresh || isBackingOff) {
    return cachedCatalog;
  }

  if (!inflightCatalogFetch) {
    inflightCatalogFetch = fetchAndCacheCatalog();
  }

  return await inflightCatalogFetch;
}

/** Usage with the two legacy token counters TokenLens prices from. */
export type UsageWithLegacyTokenFields = LanguageModelUsage & {
  cachedInputTokens?: number;
  cacheWriteTokens?: number;
  reasoningTokens?: number;
};

/**
 * Add `cachedInputTokens` and `reasoningTokens` to a usage record. TokenLens
 * 1.3 reads only these two fields to price cache reads and reasoning, and AI SDK
 * 7 no longer sets them (it keeps `inputTokenDetails.cacheReadTokens` and
 * `outputTokenDetails.reasoningTokens`). The stored `AppUsage` keeps them too,
 * so its shape is the same as on SDK 6.
 */
export function withLegacyTokenFields(
  usage: LanguageModelUsage
): UsageWithLegacyTokenFields {
  return {
    ...usage,
    cachedInputTokens: usage.inputTokenDetails?.cacheReadTokens,
    cacheWriteTokens: usage.inputTokenDetails?.cacheWriteTokens,
    reasoningTokens: usage.outputTokenDetails?.reasoningTokens,
  };
}

/** Prompt tokens of a turn by how the provider's prompt cache served them. */
export type CacheUsageSummary = {
  inputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  noCacheTokens: number;
};

/**
 * Sum the prompt-cache usage over ALL steps of a turn: every step is one billed
 * provider request. A missing value counts as 0. When a step does not report
 * `noCacheTokens`, it is the input that was neither read from nor written to
 * the cache.
 */
export function summarizeCacheUsage(
  stepUsages: readonly LanguageModelUsage[]
): CacheUsageSummary {
  const summary: CacheUsageSummary = {
    inputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    noCacheTokens: 0,
  };
  for (const usage of stepUsages) {
    const inputTokens = usage.inputTokens ?? 0;
    const cacheReadTokens = usage.inputTokenDetails?.cacheReadTokens ?? 0;
    const cacheWriteTokens = usage.inputTokenDetails?.cacheWriteTokens ?? 0;
    summary.inputTokens += inputTokens;
    summary.cacheReadTokens += cacheReadTokens;
    summary.cacheWriteTokens += cacheWriteTokens;
    summary.noCacheTokens +=
      usage.inputTokenDetails?.noCacheTokens ??
      Math.max(0, inputTokens - cacheReadTokens - cacheWriteTokens);
  }
  return summary;
}

/** The slice of a finished step the per-step cache breakdown reads. */
export type CacheBreakdownStep = {
  usage: LanguageModelUsage;
  toolCalls?: readonly { toolName?: unknown }[];
};

/** Per-step cache numbers of a turn, as comma-joined strings for the log. */
export type CacheUsageBySteps = {
  stepInputTokens: string;
  stepCacheReadTokens: string;
  stepCacheWriteTokens: string;
  stepToolCalls: string;
  toolNames: string;
};

/**
 * One entry per step, in step order, joined with commas (`"7540,9605"`): a
 * string is never cut by `console.info`, which prints only 100 array items.
 * A missing value is 0. `toolNames` are the distinct tool names in order of
 * first use; inputs and outputs are never read.
 */
export function summarizeCacheUsageBySteps(
  steps: readonly CacheBreakdownStep[]
): CacheUsageBySteps {
  const toolNames = new Set<string>();
  for (const step of steps) {
    for (const call of step.toolCalls ?? []) {
      if (typeof call.toolName === "string") {
        toolNames.add(call.toolName);
      }
    }
  }
  const join = (values: number[]): string => values.join(",");
  return {
    stepInputTokens: join(steps.map((step) => step.usage.inputTokens ?? 0)),
    stepCacheReadTokens: join(
      steps.map((step) => step.usage.inputTokenDetails?.cacheReadTokens ?? 0)
    ),
    stepCacheWriteTokens: join(
      steps.map((step) => step.usage.inputTokenDetails?.cacheWriteTokens ?? 0)
    ),
    stepToolCalls: join(steps.map((step) => step.toolCalls?.length ?? 0)),
    toolNames: [...toolNames].join(","),
  };
}

/** What the gateway says about where a step was routed (all fields may be null). */
export type GatewayRoutingFacts = {
  finalProvider: string | null;
  clientSessionIdSource: string | null;
  isAffinityPinned: boolean | null;
  affinityPinnedProvider: string | null;
};

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const asString = (value: unknown): string | null =>
  typeof value === "string" ? value : null;

/**
 * Read `providerMetadata.gateway.routing` of a step. Everything is `unknown`
 * at runtime, so anything that is not the expected primitive becomes null.
 */
export function readGatewayRouting(
  providerMetadata: unknown
): GatewayRoutingFacts {
  const routing = asRecord(
    asRecord(asRecord(providerMetadata)?.gateway)?.routing
  );
  const affinity = asRecord(routing?.affinity);
  return {
    finalProvider: asString(routing?.finalProvider),
    clientSessionIdSource: asString(routing?.clientSessionIdSource),
    isAffinityPinned:
      typeof affinity?.pinned === "boolean" ? affinity.pinned : null,
    affinityPinnedProvider: asString(affinity?.pinnedProvider),
  };
}

type MergeUsageInput = {
  usage: LanguageModelUsage;
  accumulator: ImageGenerationUsageAccumulator;
  modelId: string | undefined;
  catalog: ModelCatalog | undefined;
  /**
   * Provider cost the gateway reported for the text steps (USD), from
   * `sumGatewayCostUsd`. When present it is what gets billed: it is what the
   * owner actually pays (cache reads, off-peak rates and real list prices
   * included), to the gateway or, with the owner's own provider key, to the
   * provider. TokenLens is only the fallback for turns without it. Probed
   * 2026-10-29: TokenLens billed 2x the gateway cost on mistral-large-4 and
   * deepseek-v4.1-flash-1017, ~0.57x on glm-5.3, and charged cache reads at
   * the full input rate (5.8x on minimax-m3.1-flash).
   */
  gatewayCostUsd?: number;
};

/** A gateway cost field (decimal string or number) as USD, if it is above zero. */
function parsePositiveUsd(value: unknown): number | undefined {
  if (value == null) {
    return;
  }
  const parsed = Number.parseFloat(String(value));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

/**
 * The USD price of one step as the gateway reported it. `cost` is what the
 * gateway charged the owner. A step served with the owner's own provider key
 * (BYOK) comes back with `cost: "0"`, because the provider bills the owner
 * directly; its price is then in `marketCost`, the same figure `cost` carries
 * for a step paid with gateway credits. Probed 2026-11-28 on
 * anthropic/claude-haiku-4.5 with a BYOK key: cost "0", marketCost equal to
 * Anthropic's list price including the cache read and cache write rates.
 */
function stepGatewayCostUsd(step: {
  providerMetadata?: unknown;
}): number | undefined {
  const gateway = (step.providerMetadata as Record<string, unknown> | undefined)
    ?.gateway as Record<string, unknown> | undefined;
  return (
    parsePositiveUsd(gateway?.cost) ?? parsePositiveUsd(gateway?.marketCost)
  );
}

/**
 * Sum the gateway-reported USD cost over the steps of a text turn. Returns
 * undefined when no step carried a usable cost.
 */
export function sumGatewayCostUsd(
  steps: ReadonlyArray<{ providerMetadata?: unknown }>
): number | undefined {
  const stepCosts = steps
    .map(stepGatewayCostUsd)
    .filter((cost): cost is number => cost !== undefined);
  if (stepCosts.length === 0) {
    return;
  }
  return stepCosts.reduce((total, cost) => total + cost, 0);
}

/**
 * Resolve the TokenLens usage summary for a gateway model id, working around a
 * catalog collision: models.dev ships a "vercel" provider mirror whose model
 * keys are literally "provider/model" (e.g. "perplexity/sonar") but carry no
 * cost data. TokenLens matches gateway ids against that mirror first, yielding
 * an empty costUSD — and a $0 charge. When that happens, retry with the
 * canonical "provider:model" form, which resolves against the real provider
 * entry and its pricing.
 */
function resolveUsageSummary({
  modelId,
  usage,
  catalog,
}: {
  modelId: string;
  usage: LanguageModelUsage;
  catalog: ModelCatalog;
}): ReturnType<typeof getUsage> {
  const pricedUsage = withLegacyTokenFields(usage);
  const summary = getUsage({ modelId, usage: pricedUsage, providers: catalog });

  if (summary.costUSD?.totalUSD !== undefined || !modelId.includes("/")) {
    return summary;
  }

  const canonical = getUsage({
    modelId: modelId.replace("/", ":"),
    usage: pricedUsage,
    providers: catalog,
  });

  return canonical.costUSD?.totalUSD === undefined ? summary : canonical;
}

/**
 * Merge raw model usage with image-tool usage and cost enrichment.
 *
 * - missing modelId → token-count merge only (no cost fields)
 * - otherwise → spread the TokenLens summary (when a catalog is available),
 *   merge the image accumulator's tokens into the token totals, and set
 *   `costUSD.totalUSD` — the field both `usageChargeUsd` (billing) and the UI
 *   read — to the text cost (gateway cost when reported, else the TokenLens
 *   price) plus the image accumulator's provider cost. Without the latter the
 *   in-chat `generateImage` tool cost is never charged. A missing catalog (cold
 *   instance whose models.dev fetch failed) no longer zeroes the charge: the
 *   gateway and image-tool costs are still billed. The per-part
 *   `inputUSD`/`outputUSD` stay TokenLens figures (absent without a catalog).
 */
export function mergeUsage({
  usage,
  accumulator,
  modelId,
  catalog,
  gatewayCostUsd,
}: MergeUsageInput): AppUsage {
  const mergedInputTokens =
    (usage.inputTokens ?? 0) + accumulator.totalInputTokens;
  const mergedOutputTokens =
    (usage.outputTokens ?? 0) + accumulator.totalOutputTokens;

  if (!modelId) {
    return {
      ...withLegacyTokenFields(usage),
      inputTokens: mergedInputTokens,
      outputTokens: mergedOutputTokens,
    } as AppUsage;
  }

  const summary = catalog
    ? resolveUsageSummary({ modelId, usage, catalog })
    : undefined;
  const catalogTotalUsd = summary?.costUSD?.totalUSD;
  // Gateway cost first (what the owner pays), TokenLens as the fallback.
  const chatTotalUsd = gatewayCostUsd ?? catalogTotalUsd ?? 0;
  if (gatewayCostUsd === undefined && !catalogTotalUsd) {
    console.warn(
      "[ALARM-USAGE]No gateway cost and no TokenLens price, text billed $0",
      { modelId, hasCatalog: catalog !== undefined }
    );
    if (mergedInputTokens + mergedOutputTokens > 0) {
      scheduleOpsAlert({
        key: "chat-unpriced-turn",
        dedupeId: modelId,
        title: "Ответ в чате не имеет цены и не списан",
        message:
          "Ни шлюз, ни справочник цен не дали стоимость, пользователь получил ответ бесплатно. Проверьте эту модель.",
        details: { modelId, hasCatalog: catalog !== undefined },
      });
    }
  }

  return {
    ...withLegacyTokenFields(usage),
    ...summary,
    modelId,
    inputTokens: mergedInputTokens,
    outputTokens: mergedOutputTokens,
    // Fold the in-chat image-tool provider cost into the charged/displayed
    // total. usageChargeUsd() and the UI both read costUSD.totalUSD, so the
    // accumulated image cost must land here — the previous `inputCost` field
    // was read by nothing, so that cost was silently dropped from billing.
    costUSD: {
      ...summary?.costUSD,
      totalUSD: chatTotalUsd + accumulator.totalCost,
    },
  } as AppUsage;
}

/**
 * The USD amount to charge for a merged usage record: inputCost + outputCost.
 * Matches the previous inline charge computation exactly.
 */
export function usageChargeUsd(usage: AppUsage): number {
  const totalUSD = usage.costUSD?.totalUSD;

  if (!totalUSD) {
    console.warn("[ALARM-USAGE]No totalUSD found in usage", usage);
    return 0;
  }

  return totalUSD;
}

// --- Aborted turns (user pressed Stop) --------------------------------------
//
// On abort the AI SDK reports usage only for FINISHED steps; the running step
// has no usage at all. We bill finished steps at their real cost and add an
// estimate for what the running step produced up to the stop.

const CYRILLIC_CHARS_PER_TOKEN = 2.5;
const OTHER_CHARS_PER_TOKEN = 4;
const CYRILLIC_FIRST = 0x04_00;
const CYRILLIC_LAST = 0x04_ff;

/**
 * Rough token estimate from characters (no tokenizer is installed): Cyrillic
 * costs ~2.5 chars/token, everything else ~4. Only used to bill the step that
 * was cut off by a stop, never for completed steps.
 */
export function estimateTokens(text: string): number {
  if (!text) {
    return 0;
  }

  let cyrillic = 0;
  let other = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code >= CYRILLIC_FIRST && code <= CYRILLIC_LAST) {
      cyrillic += 1;
    } else {
      other += 1;
    }
  }

  return Math.ceil(
    cyrillic / CYRILLIC_CHARS_PER_TOKEN + other / OTHER_CHARS_PER_TOKEN
  );
}

/** The subset of a `streamText` `onChunk` chunk the tracker reads. */
type InFlightChunk = {
  type: string;
  text?: string;
  delta?: string;
  toolCallId?: string;
  toolName?: string;
};

export type InFlightStepTracker = {
  /** Feed every `onChunk` chunk. Synchronous: a returned promise pauses the stream. */
  onChunk: (chunk: InFlightChunk) => void;
  /** Forget the running step (call from `onStepEnd`). */
  reset: () => void;
  /**
   * Tool calls the model issued in the running step whose result has not been
   * seen yet. A call counts from its `tool-call` chunk, although the SDK starts
   * the tool only when the step's `finish` part arrives (and not at all unless
   * that step finished with `stop` or `tool-calls`). Note `onChunk` never reports
   * `tool-error`, so a failed call, or one that never started, stays pending
   * until the step finishes (`reset`).
   */
  pendingToolCalls: () => number;
  /** True while a call to the tool `name` is pending. */
  hasPendingTool: (name: string) => boolean;
  /** Everything the running step has generated so far (text, reasoning, tool input). */
  outputText: () => string;
};

/**
 * Accumulates what the currently running step has streamed so far, so that a
 * stop in the middle of a step can still be billed for its output.
 */
export function createInFlightStepTracker(): InFlightStepTracker {
  let pieces: string[] = [];
  // toolCallId -> toolName
  const pendingTools = new Map<string, string>();

  return {
    onChunk(chunk) {
      switch (chunk.type) {
        case "tool-call":
          if (chunk.toolCallId) {
            pendingTools.set(chunk.toolCallId, chunk.toolName ?? "");
          }
          break;
        case "tool-result":
        case "tool-error":
          if (chunk.toolCallId) {
            pendingTools.delete(chunk.toolCallId);
          }
          break;
        case "text-delta":
        case "reasoning-delta":
          if (chunk.text) {
            pieces.push(chunk.text);
          }
          break;
        case "tool-input-delta":
          if (chunk.delta) {
            pieces.push(chunk.delta);
          }
          break;
        default:
          break;
      }
    },
    reset() {
      pieces = [];
      pendingTools.clear();
    },
    pendingToolCalls() {
      return pendingTools.size;
    },
    hasPendingTool(name) {
      return [...pendingTools.values()].includes(name);
    },
    outputText() {
      return pieces.join("");
    },
  };
}

/**
 * TokenLens price (USD) for a usage record, or undefined when the model has no
 * price in the catalog (or there is no catalog at all).
 */
export function priceUsageUsd({
  modelId,
  usage,
  catalog,
}: {
  modelId: string;
  usage: LanguageModelUsage;
  catalog: ModelCatalog | undefined;
}): number | undefined {
  if (!catalog) {
    return;
  }
  const totalUsd = resolveUsageSummary({ modelId, usage, catalog }).costUSD
    ?.totalUSD;
  return totalUsd && totalUsd > 0 ? totalUsd : undefined;
}

/** The slice of a finished `StepResult` that abort billing needs. */
export type AbortedTurnStep = {
  usage: LanguageModelUsage;
  finishReason?: string;
  providerMetadata?: unknown;
  toolResults?: readonly { output?: unknown }[];
};

const sumDefined = (
  ...values: Array<number | undefined>
): number | undefined =>
  values.some((value) => value !== undefined)
    ? values.reduce<number>((total, value) => total + (value ?? 0), 0)
    : undefined;

/** Sum the usage of finished steps into one `LanguageModelUsage`. */
function sumStepUsage(steps: readonly AbortedTurnStep[]): LanguageModelUsage {
  const total: LanguageModelUsage = {
    inputTokens: undefined,
    inputTokenDetails: {
      noCacheTokens: undefined,
      cacheReadTokens: undefined,
      cacheWriteTokens: undefined,
    },
    outputTokens: undefined,
    outputTokenDetails: { textTokens: undefined, reasoningTokens: undefined },
    totalTokens: undefined,
  };

  for (const { usage } of steps) {
    total.inputTokens = sumDefined(total.inputTokens, usage.inputTokens);
    total.outputTokens = sumDefined(total.outputTokens, usage.outputTokens);
    total.totalTokens = sumDefined(total.totalTokens, usage.totalTokens);
    total.inputTokenDetails = {
      noCacheTokens: sumDefined(
        total.inputTokenDetails.noCacheTokens,
        usage.inputTokenDetails?.noCacheTokens
      ),
      cacheReadTokens: sumDefined(
        total.inputTokenDetails.cacheReadTokens,
        usage.inputTokenDetails?.cacheReadTokens
      ),
      cacheWriteTokens: sumDefined(
        total.inputTokenDetails.cacheWriteTokens,
        usage.inputTokenDetails?.cacheWriteTokens
      ),
    };
    total.outputTokenDetails = {
      textTokens: sumDefined(
        total.outputTokenDetails.textTokens,
        usage.outputTokenDetails?.textTokens
      ),
      reasoningTokens: sumDefined(
        total.outputTokenDetails.reasoningTokens,
        usage.outputTokenDetails?.reasoningTokens
      ),
    };
  }

  return withLegacyTokenFields(total);
}

/**
 * A step that ended for one of these reasons was the model's last: no further
 * step can have been running when the stop landed.
 */
const TERMINAL_FINISH_REASONS = new Set(["stop", "length", "content-filter"]);

/** Rough token size of the tool outputs the next step would be fed. */
function estimateToolResultTokens(step: AbortedTurnStep): number {
  let tokens = 0;
  for (const result of step.toolResults ?? []) {
    try {
      tokens += estimateTokens(
        readLookupModelText(result.output) ??
          JSON.stringify(result.output) ??
          ""
      );
    } catch {
      // Unserializable output: skip, this is only an estimate.
    }
  }
  return tokens;
}

type AbortedTurnUsageInput = {
  /** Steps that finished before the stop (`onAbort` / `onEnd` `steps`). */
  steps: readonly AbortedTurnStep[];
  /** Output generated by the step that was running when the stop landed. */
  inFlightOutputText: string;
  /** Text sent to the model for the first step (system prompt + history). */
  promptText: string;
  /**
   * The stop took effect exactly when a step finished (a deferred stop released
   * by `onStepEnd`): no further step was started, so none is estimated.
   */
  atStepBoundary?: boolean;
  accumulator: ImageGenerationUsageAccumulator;
  modelId: string;
  catalog: ModelCatalog | undefined;
};

/**
 * Usage record for a turn the user stopped. Finished steps are billed at the
 * gateway-reported cost (TokenLens as the fallback); the running step is
 * estimated from characters and priced with TokenLens. If the running step
 * cannot be priced, only the finished steps are charged (and it is logged).
 */
export function computeAbortedTurnUsage({
  steps,
  inFlightOutputText,
  promptText,
  atStepBoundary = false,
  accumulator,
  modelId,
  catalog,
}: AbortedTurnUsageInput): AppUsage {
  const finishedUsage = sumStepUsage(steps);
  const finishedUsd =
    sumGatewayCostUsd(steps) ??
    (steps.length > 0
      ? priceUsageUsd({ modelId, usage: finishedUsage, catalog })
      : undefined);

  const lastStep = steps.at(-1);
  // The stop can land right after the model's final step (or after the turn
  // fully completed): then nothing was running and there is nothing to estimate.
  const hasRunningStep =
    !atStepBoundary &&
    (lastStep === undefined ||
      inFlightOutputText !== "" ||
      !TERMINAL_FINISH_REASONS.has(lastStep.finishReason ?? ""));

  const runningInputTokens = (() => {
    if (!hasRunningStep) {
      return 0;
    }
    return lastStep
      ? (lastStep.usage.inputTokens ?? 0) +
          (lastStep.usage.outputTokens ?? 0) +
          estimateToolResultTokens(lastStep)
      : estimateTokens(promptText);
  })();
  const runningOutputTokens = estimateTokens(inFlightOutputText);
  const runningUsage = {
    inputTokens: runningInputTokens,
    outputTokens: runningOutputTokens,
    totalTokens: runningInputTokens + runningOutputTokens,
    inputTokenDetails: {
      noCacheTokens: runningInputTokens,
      cacheReadTokens: undefined,
      cacheWriteTokens: undefined,
    },
    outputTokenDetails: {
      textTokens: runningOutputTokens,
      reasoningTokens: undefined,
    },
  } satisfies LanguageModelUsage;
  const runningUsd = hasRunningStep
    ? priceUsageUsd({ modelId, usage: runningUsage, catalog })
    : 0;

  if (runningUsd === undefined) {
    console.warn("[ALARM-USAGE] aborted step unpriced", {
      modelId,
      hasCatalog: catalog !== undefined,
      finishedSteps: steps.length,
      runningInputTokens,
      runningOutputTokens,
    });
  }

  const totalUsd = (finishedUsd ?? 0) + (runningUsd ?? 0);
  // Token counts: finished steps exactly, plus the running step only when it
  // was priced, so the displayed tokens match what was charged.
  const usage: LanguageModelUsage =
    runningUsd === undefined
      ? finishedUsage
      : {
          ...finishedUsage,
          inputTokens: (finishedUsage.inputTokens ?? 0) + runningInputTokens,
          outputTokens: (finishedUsage.outputTokens ?? 0) + runningOutputTokens,
          totalTokens:
            (finishedUsage.totalTokens ?? 0) +
            runningInputTokens +
            runningOutputTokens,
        };

  return mergeUsage({
    usage,
    accumulator,
    modelId,
    catalog,
    gatewayCostUsd: totalUsd > 0 ? totalUsd : undefined,
  });
}

type ErroredTurnUsageInput = {
  /** Steps that finished before the stream failed. */
  steps: readonly AbortedTurnStep[];
  accumulator: ImageGenerationUsageAccumulator;
  modelId: string;
  catalog: ModelCatalog | undefined;
};

/**
 * Usage record for a turn whose stream failed (provider or network error, no
 * user stop). The steps that finished are billed at the gateway-reported cost
 * (TokenLens as the fallback), plus the image-tool cost already spent. The step
 * that failed is never estimated: the user did not get its output.
 */
export function computeErroredTurnUsage({
  steps,
  accumulator,
  modelId,
  catalog,
}: ErroredTurnUsageInput): AppUsage {
  return mergeUsage({
    usage: sumStepUsage(steps),
    accumulator,
    modelId,
    catalog,
    // No finished step means no text to pay for: price it at zero instead of
    // asking TokenLens about an empty usage record.
    gatewayCostUsd: steps.length > 0 ? sumGatewayCostUsd(steps) : 0,
  });
}
