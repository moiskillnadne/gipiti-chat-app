import {
  generateText,
  type LanguageModelUsage,
  NoObjectGeneratedError,
  NoOutputGeneratedError,
  Output,
} from "ai";

import type { GatewayModelShortId } from "@/lib/ai/gateway-model-ids";
import { myProvider } from "@/lib/ai/providers";
import {
  highestAmount,
  parseUsdAmount,
  sumPresentAmounts,
} from "@/server/integrations/ai-gateway/parse-usd-amount";
import {
  type ExtractionUsage,
  MemoryExtractionError,
} from "@/server/modules/memory/extraction-error";
import { buildExtractionPrompt } from "@/server/modules/memory/extraction-prompt";
import { extractionSchema } from "@/server/modules/memory/extraction-schema";
import { MODEL_MAX_OUTPUT_TOKENS } from "@/server/modules/memory/memory-config";
import type { MemoryFact } from "@/server/modules/memory/memory-fact";
import type { TranscriptLine } from "@/server/modules/memory/select-transcript";
import {
  type ValidationResult,
  validateOperations,
} from "@/server/modules/memory/validate-operations";

export const DEFAULT_MEMORY_MODEL_ID = "memory-model";

export type ExtractMemoryInput = {
  projectName: string;
  projectInstructions: string | null;
  facts: readonly MemoryFact[];
  lines: readonly TranscriptLine[];
  modelId?: GatewayModelShortId;
  abortSignal?: AbortSignal;
};

export type ExtractMemoryResult = ValidationResult & {
  usage: ExtractionUsage;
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

const toExtractionUsage = (usage: LanguageModelUsage): ExtractionUsage => ({
  inputTokens: usage.inputTokens ?? 0,
  outputTokens: usage.outputTokens ?? 0,
});

/**
 * Asks the model what to change in a project's memory and checks its answer.
 * Telemetry records neither messages nor facts. An answer that cannot be read
 * is thrown as `MemoryExtractionError`.
 */
export const extractMemory = async ({
  projectName,
  projectInstructions,
  facts,
  lines,
  modelId = DEFAULT_MEMORY_MODEL_ID,
  abortSignal,
}: ExtractMemoryInput): Promise<ExtractMemoryResult> => {
  const { instructions, prompt } = buildExtractionPrompt({
    projectName,
    projectInstructions,
    facts,
    lines,
  });
  // The step ends before its answer is parsed, so these survive a bad answer.
  let finishReason = "unknown";
  let costUsd: number | null = null;
  const generate = () =>
    generateText({
      model: myProvider.languageModel(modelId),
      instructions,
      prompt,
      output: Output.object({ schema: extractionSchema }),
      abortSignal,
      maxOutputTokens: MODEL_MAX_OUTPUT_TOKENS,
      telemetry: {
        functionId: "project-memory-extraction",
        recordInputs: false,
        recordOutputs: false,
      },
      onStepFinish: (step) => {
        finishReason = step.finishReason;
        costUsd = readCostUsd(step.providerMetadata);
      },
    });

  try {
    const result = await generate();

    return {
      ...validateOperations({
        operations: result.output.operations,
        facts,
        lines,
      }),
      usage: toExtractionUsage(result.usage),
      costUsd: readCostUsd(result.providerMetadata),
    };
  } catch (error) {
    if (NoObjectGeneratedError.isInstance(error)) {
      throw new MemoryExtractionError({
        finishReason: error.finishReason ?? finishReason,
        usage: error.usage ? toExtractionUsage(error.usage) : null,
        costUsd,
      });
    }
    // An answer cut off before its end is never parsed.
    if (NoOutputGeneratedError.isInstance(error)) {
      throw new MemoryExtractionError({
        finishReason,
        usage: null,
        costUsd,
      });
    }
    throw error;
  }
};
