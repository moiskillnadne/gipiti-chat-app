import type { LanguageModelUsage } from "ai";
import {
  LOOKUP_ANSWER_RESERVE_TOKENS,
  MIN_CAPPED_OUTPUT_TOKENS,
  STEP_OUTPUT_CEILING_TOKENS,
  UNCAPPED_OUTPUT_TOKENS,
} from "@/lib/billing/constants";
import { getGatewayCatalog } from "@/server/integrations/ai-gateway/catalog";
import { getModelPricing } from "@/server/modules/public-api/model-pricing";
import { sumGatewayCostUsd } from "./usage";

// What a text step costs and how long its output may be, for `turn-budget.ts`.

export const MICRO_USD = 1_000_000;

export type BudgetStep = {
  usage: LanguageModelUsage;
  providerMetadata?: unknown;
};

export type TurnModelPrice = {
  /** Headline prices: what a finished step is assumed to have cost. */
  inputUsdPerToken: number;
  outputUsdPerToken: number;
  /** The highest output price (tiers, dearer providers): caps and claims. */
  maxOutputUsdPerToken: number;
  /** What writing a prompt token to the cache costs above reading it. */
  cacheWritePremiumUsdPerToken: number;
  /** What a prompt token costs above reading it from the cache; 0 if unknown. */
  cacheReadDiscountUsdPerToken: number;
  maxOutputTokens: number | null;
};

export const readGatewayModelPrice = async (
  gatewayModelId: string
): Promise<TurnModelPrice | null> => {
  const catalog = await getGatewayCatalog();
  const entry = catalog?.get(gatewayModelId);
  const pricing = entry ? getModelPricing(entry) : null;
  if (!(entry && pricing)) {
    return null;
  }
  const { inputCacheWriteUsdPerToken, inputCacheReadUsdPerToken } =
    entry.pricing;
  return {
    inputUsdPerToken: pricing.inputUsdPerToken,
    outputUsdPerToken: pricing.outputUsdPerToken,
    maxOutputUsdPerToken: pricing.maxOutputUsdPerToken,
    cacheWritePremiumUsdPerToken:
      (inputCacheWriteUsdPerToken ?? pricing.inputUsdPerToken) -
      (inputCacheReadUsdPerToken ?? pricing.inputUsdPerToken),
    cacheReadDiscountUsdPerToken:
      pricing.inputUsdPerToken -
      (inputCacheReadUsdPerToken ?? pricing.inputUsdPerToken),
    maxOutputTokens: entry.maxOutputTokens,
  };
};

/** The gateway's cost of a step, else its tokens at the catalog price. */
export const stepCostUsd = (
  step: BudgetStep,
  price: TurnModelPrice | null
): number => {
  const gatewayCost = sumGatewayCostUsd([step]);
  if (gatewayCost !== undefined) {
    return gatewayCost;
  }
  return price
    ? (step.usage.inputTokens ?? 0) * price.inputUsdPerToken +
        (step.usage.outputTokens ?? 0) * price.outputUsdPerToken
    : 0;
};

/**
 * What the step after `step` is expected to cost. With the tools kept, the
 * cached prefix survives, so what `step` paid to write it is not paid again:
 * step 0 of a long chat writes the cache and the later steps only read it.
 */
export const nextStepCostUsd = ({
  step,
  price,
  keepsCache,
}: {
  step: BudgetStep;
  price: TurnModelPrice | null;
  keepsCache: boolean;
}): number => {
  const cost = stepCostUsd(step, price);
  if (!(keepsCache && price)) {
    return cost;
  }
  const writtenTokens = step.usage.inputTokenDetails?.cacheWriteTokens ?? 0;
  return Math.max(0, cost - writtenTokens * price.cacheWritePremiumUsdPerToken);
};

/**
 * What a step without the tools pays on top of `step`: the prompt tokens
 * `step` read from the cache are charged at the input price again.
 */
export const uncachedExtraUsd = (
  step: BudgetStep,
  price: TurnModelPrice | null
): number =>
  (step.usage.inputTokenDetails?.cacheReadTokens ?? 0) *
  (price?.cacheReadDiscountUsdPerToken ?? 0);

/**
 * What reading `resultTokens` of tool results costs the step after the call:
 * they are new prompt tokens, so they are written to the cache.
 */
export const lookupResultsMicroUsd = (
  resultTokens: number,
  price: TurnModelPrice | null
): number =>
  price
    ? Math.ceil(
        resultTokens *
          (price.inputUsdPerToken -
            price.cacheReadDiscountUsdPerToken +
            price.cacheWritePremiumUsdPerToken) *
          MICRO_USD
      )
    : 0;

/** The money a further lookup leaves for the answer after it. */
export const answerReserveMicroUsd = (price: TurnModelPrice | null): number =>
  price
    ? Math.ceil(
        LOOKUP_ANSWER_RESERVE_TOKENS * price.outputUsdPerToken * MICRO_USD
      )
    : 0;

/** The most a running step claims from the user's other turns. */
export const stepClaimMicroUsd = (price: TurnModelPrice | null): number =>
  price?.maxOutputTokens
    ? Math.ceil(
        Math.min(price.maxOutputTokens, STEP_OUTPUT_CEILING_TOKENS) *
          price.maxOutputUsdPerToken *
          MICRO_USD
      )
    : 0;

/**
 * What a running step is expected to take from the user's other turns: what it
 * is expected to cost, at least a floor-sized answer, never above the most.
 */
export const expectedStepClaimMicroUsd = (
  price: TurnModelPrice | null,
  runningStepMicroUsd: number
): number =>
  Math.min(
    stepClaimMicroUsd(price),
    Math.max(
      runningStepMicroUsd,
      Math.ceil(
        MIN_CAPPED_OUTPUT_TOKENS *
          (price?.maxOutputUsdPerToken ?? 0) *
          MICRO_USD
      )
    )
  );

export type OutputCap = {
  maxOutputTokens: number;
  /** The money, not the ceiling, set the cap. */
  isBalanceCap: boolean;
};

/**
 * The output cap of a step, or undefined when the money pays for the model's
 * whole maximum, or for `UNCAPPED_OUTPUT_TOKENS`, and the request stays as it
 * is.
 */
export const outputCap = (
  remainingMicroUsd: number,
  price: TurnModelPrice | null
): OutputCap | undefined => {
  if (!price?.maxOutputTokens) {
    return;
  }
  const affordable = Math.floor(
    remainingMicroUsd / (price.maxOutputUsdPerToken * MICRO_USD)
  );
  if (affordable >= Math.min(price.maxOutputTokens, UNCAPPED_OUTPUT_TOKENS)) {
    return;
  }
  const ceiling = Math.min(STEP_OUTPUT_CEILING_TOKENS, price.maxOutputTokens);
  return {
    maxOutputTokens: Math.max(
      Math.min(affordable, ceiling),
      Math.min(MIN_CAPPED_OUTPUT_TOKENS, price.maxOutputTokens)
    ),
    isBalanceCap: affordable < ceiling,
  };
};
