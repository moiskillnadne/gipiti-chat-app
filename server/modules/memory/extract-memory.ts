import type { GatewayProviderOptions } from "@ai-sdk/gateway";
import { generateText, Output } from "ai";

import {
  GATEWAY_MODEL_IDS,
  type GatewayModelShortId,
} from "@/lib/ai/gateway-model-ids";
import { myProvider } from "@/lib/ai/providers";
import {
  highestAmount,
  parseUsdAmount,
  sumPresentAmounts,
} from "@/server/integrations/ai-gateway/parse-usd-amount";
import { buildExtractionPrompt } from "@/server/modules/memory/extraction-prompt";
import { extractionSchema } from "@/server/modules/memory/extraction-schema";
import type { MemoryFact } from "@/server/modules/memory/memory-fact";
import type { TranscriptLine } from "@/server/modules/memory/select-transcript";
import {
  type ValidationResult,
  validateOperations,
} from "@/server/modules/memory/validate-operations";

export const DEFAULT_MEMORY_MODEL_ID = "memory-model";

/** Gateway ids tried in order when the model itself fails. */
const FALLBACK_MODEL_IDS: readonly string[] = [
  GATEWAY_MODEL_IDS["title-model"],
  GATEWAY_MODEL_IDS["haiku-5.5"],
];

export type ExtractMemoryInput = {
  projectName: string;
  projectInstructions: string | null;
  facts: readonly MemoryFact[];
  lines: readonly TranscriptLine[];
  modelId?: GatewayModelShortId;
  /** Empty when the answer of exactly `modelId` is wanted (the evaluation). */
  fallbackModelIds?: readonly string[];
  abortSignal?: AbortSignal;
};

export type ExtractMemoryResult = ValidationResult & {
  usage: { inputTokens: number; outputTokens: number };
  /** What the generation cost, USD; null when the gateway did not say. */
  costUsd: number | null;
};

/**
 * A generation served with our own provider key (BYOK) reports `cost` 0 and
 * the real amount in `marketCost`, so the highest amount present counts.
 */
const readCostUsd = (providerMetadata: unknown): number | null => {
  const gateway = (
    providerMetadata as { gateway?: Record<string, unknown> } | undefined
  )?.gateway;
  return gateway
    ? highestAmount([
        parseUsdAmount(gateway.gatewayCost),
        parseUsdAmount(gateway.cost),
        sumPresentAmounts([gateway.marketCost, gateway.surchargeCost]),
      ])
    : null;
};

/**
 * Asks the model what to change in a project's memory and checks its answer.
 * Telemetry records neither messages nor facts.
 */
export const extractMemory = async ({
  projectName,
  projectInstructions,
  facts,
  lines,
  modelId = DEFAULT_MEMORY_MODEL_ID,
  fallbackModelIds = FALLBACK_MODEL_IDS,
  abortSignal,
}: ExtractMemoryInput): Promise<ExtractMemoryResult> => {
  const { instructions, prompt } = buildExtractionPrompt({
    projectName,
    projectInstructions,
    facts,
    lines,
  });
  const result = await generateText({
    model: myProvider.languageModel(modelId),
    instructions,
    prompt,
    output: Output.object({ schema: extractionSchema }),
    abortSignal,
    telemetry: {
      functionId: "project-memory-extraction",
      recordInputs: false,
      recordOutputs: false,
    },
    ...(fallbackModelIds.length > 0 && {
      providerOptions: {
        gateway: {
          models: [...fallbackModelIds],
        } satisfies GatewayProviderOptions,
      },
    }),
  });

  return {
    ...validateOperations({
      operations: result.output.operations,
      facts,
      lines,
    }),
    usage: {
      inputTokens: result.usage.inputTokens ?? 0,
      outputTokens: result.usage.outputTokens ?? 0,
    },
    costUsd: readCostUsd(result.providerMetadata),
  };
};
