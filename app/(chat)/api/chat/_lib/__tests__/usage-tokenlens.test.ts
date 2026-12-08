import { beforeAll, describe, expect, it, vi } from "vitest";

import {
  type AbortedTurnStep,
  computeAbortedTurnUsage,
  computeErroredTurnUsage,
  priceUsageUsd,
} from "../usage";
import {
  TOKENLENS_TEST_CATALOG,
  TOKENLENS_TEST_MODEL_ID,
} from "./fixtures/tokenlens-catalog";
import { runTwoStepTurn } from "./fixtures/two-step-turn";

// These tests use the REAL TokenLens and usage objects produced by a REAL
// `streamText` run, so they notice when the SDK stops filling the legacy
// `cachedInputTokens` / `reasoningTokens` fields that TokenLens reads.
//
// Rates (USD per 1M tokens): input 2, output 8, reasoning 12, cache read 0.5.
// Step 1: input 1000 (300 cache read), output 200 (80 reasoning).
// Step 2: input 2000 (800 cache read), output 500 (150 reasoning).

const NO_IMAGE_USAGE = {
  totalInputTokens: 0,
  totalOutputTokens: 0,
  totalCost: 0,
  generationCount: 0,
};

const toBilledSteps = (
  steps: Awaited<ReturnType<typeof runTwoStepTurn>>
): AbortedTurnStep[] =>
  steps.map((step) => ({
    usage: step.usage,
    finishReason: step.finishReason,
    providerMetadata: step.providerMetadata,
    toolResults: step.toolResults,
  }));

describe("usage pricing with the real TokenLens", () => {
  let stepsWithoutGatewayCost: AbortedTurnStep[];
  let stepsWithGatewayCost: AbortedTurnStep[];

  beforeAll(async () => {
    vi.spyOn(console, "warn").mockImplementation(vi.fn());
    stepsWithoutGatewayCost = toBilledSteps(await runTwoStepTurn());
    stepsWithGatewayCost = toBilledSteps(
      await runTwoStepTurn({ gatewayCosts: ["0.01", "0.02"] })
    );
  });

  it("prices one step with its cache-read and reasoning tokens", () => {
    // Arrange
    const [, answerStep] = stepsWithoutGatewayCost;

    // Act
    const priceUsd = priceUsageUsd({
      modelId: TOKENLENS_TEST_MODEL_ID,
      usage: answerStep.usage,
      catalog: TOKENLENS_TEST_CATALOG,
    });

    // Assert
    // 2000 * 2/1M (input) + 500 * 8/1M (output) + 150 * 12/1M (reasoning)
    // + 800 * 0.5/1M (cache read) = 0.004 + 0.004 + 0.0018 + 0.0004
    expect(priceUsd).toBeCloseTo(0.0102, 12);
  });

  it("prices a stopped turn at the sum of its finished steps", () => {
    // Arrange
    const steps = stepsWithoutGatewayCost;

    // Act
    const usage = computeAbortedTurnUsage({
      steps,
      inFlightOutputText: "",
      promptText: "",
      atStepBoundary: true,
      accumulator: NO_IMAGE_USAGE,
      modelId: TOKENLENS_TEST_MODEL_ID,
      catalog: TOKENLENS_TEST_CATALOG,
    });

    // Assert
    // input 3000 * 2/1M + output 700 * 8/1M + reasoning 230 * 12/1M
    // + cache read 1100 * 0.5/1M = 0.006 + 0.0056 + 0.00276 + 0.00055
    expect(usage.costUSD?.totalUSD).toBeCloseTo(0.014_91, 12);
    expect(usage.costUSD?.reasoningUSD).toBeCloseTo(0.002_76, 12);
    expect(usage.costUSD?.cacheReadUSD).toBeCloseTo(0.000_55, 12);
  });

  it("bills a stopped turn at the gateway cost when the steps carry it", () => {
    // Arrange
    const steps = stepsWithGatewayCost;

    // Act
    const usage = computeAbortedTurnUsage({
      steps,
      inFlightOutputText: "",
      promptText: "",
      atStepBoundary: true,
      accumulator: NO_IMAGE_USAGE,
      modelId: TOKENLENS_TEST_MODEL_ID,
      catalog: TOKENLENS_TEST_CATALOG,
    });

    // Assert
    // 0.01 + 0.02 reported by the gateway, whatever TokenLens would say
    expect(usage.costUSD?.totalUSD).toBeCloseTo(0.03, 12);
  });

  it("prices an errored turn at the sum of its finished steps", () => {
    // Arrange
    const steps = stepsWithoutGatewayCost;

    // Act
    const usage = computeErroredTurnUsage({
      steps,
      accumulator: NO_IMAGE_USAGE,
      modelId: TOKENLENS_TEST_MODEL_ID,
      catalog: TOKENLENS_TEST_CATALOG,
    });

    // Assert
    // Same arithmetic as the stopped turn: 0.006 + 0.0056 + 0.00276 + 0.00055
    expect(usage.costUSD?.totalUSD).toBeCloseTo(0.014_91, 12);
    expect(usage.costUSD?.reasoningUSD).toBeCloseTo(0.002_76, 12);
    expect(usage.costUSD?.cacheReadUSD).toBeCloseTo(0.000_55, 12);
  });

  it("bills an errored turn at the gateway cost when the steps carry it", () => {
    // Arrange
    const steps = stepsWithGatewayCost;

    // Act
    const usage = computeErroredTurnUsage({
      steps,
      accumulator: NO_IMAGE_USAGE,
      modelId: TOKENLENS_TEST_MODEL_ID,
      catalog: TOKENLENS_TEST_CATALOG,
    });

    // Assert
    expect(usage.costUSD?.totalUSD).toBeCloseTo(0.03, 12);
  });
});
