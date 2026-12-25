import type { ImageGenerationGate } from "@/lib/ai/tools/generate-image";
import type { SearchGate } from "@/lib/ai/tools/search-gate";
import { TOOL_ROUND_RESERVE_STEPS } from "@/lib/billing/constants";
import type { OtherTurnsClaims } from "@/server/modules/billing/turn-spend";
import { createTurnGates } from "./turn-budget-gates";
import { createTurnBudgetIo, type TurnBudgetDeps } from "./turn-budget-io";
import {
  type BudgetStep,
  expectedStepClaimMicroUsd,
  MICRO_USD,
  nextStepCostUsd,
  outputCap,
  stepClaimMicroUsd,
  stepCostUsd,
  type TurnModelPrice,
  uncachedExtraUsd,
} from "./turn-budget-pricing";

export type { TurnBudgetDeps } from "./turn-budget-io";

export type TurnStepPlan = {
  isFinalForced: boolean;
  maxOutputTokens?: number;
};

export type TurnBudget = ImageGenerationGate &
  SearchGate & {
    /** Decide what the step about to run may spend. Never throws. */
    planStep: (input: {
      stepNumber: number;
      steps: readonly BudgetStep[];
      /** The gateway model id. */
      modelId: string;
      /** The final step keeps the tools, so the cached prompt survives it. */
      keepsTools: boolean;
    }) => Promise<TurnStepPlan>;
    hasForcedFinalStep: () => boolean;
    /** The last planned step's output was capped because of the balance. */
    wasLastStepBalanceCapped: () => boolean;
    /** Drop the turn's claim; nothing is claimed afterwards. Never rejects. */
    release: () => Promise<void>;
  };

/**
 * Keeps one text turn's cost near the user's balance. The balance is read again
 * before every step (web search charges it mid-turn, other turns charge it when
 * they end); what this turn has spent and not yet been charged, and what the
 * user's other running turns have claimed, are taken off it. Images and web
 * lookups are checked before they run (`turn-budget-gates.ts`). Without balance
 * information there is no limit beyond the image count.
 */
export function createTurnBudget({
  userId,
  chatId,
  claimId,
  ttlMs,
  readImageSpendUsd,
  deps,
}: {
  userId: string;
  chatId: string;
  /** Server-generated and unique per turn: a shared id would share a claim. */
  claimId: string;
  ttlMs: number;
  /** The image tool's real cost so far. */
  readImageSpendUsd: () => number;
  deps?: Partial<TurnBudgetDeps>;
}): TurnBudget {
  const io = createTurnBudgetIo({ userId, chatId, claimId, ttlMs, deps });

  let finishedStepsMicroUsd = 0;
  /** What the running step is expected to cost. */
  let runningStepMicroUsd = 0;
  let currentPrice: TurnModelPrice | null = null;
  let expectedClaimMicroUsd = 0;
  let ceilingClaimMicroUsd = 0;
  let isFinalStepForced = false;
  let isLastStepBalanceCapped = false;
  let isCapLogged = false;

  const spentMicroUsd = (): number =>
    finishedStepsMicroUsd +
    Math.ceil(readImageSpendUsd() * MICRO_USD) +
    gates.reservedImagesMicroUsd();

  const claim = (
    spent: number,
    availableMicroUsd: number
  ): Promise<OtherTurnsClaims> =>
    io.claim({
      spentMicroUsd: spent,
      expectedStepMicroUsd: expectedClaimMicroUsd,
      ceilingStepMicroUsd: ceilingClaimMicroUsd,
      availableMicroUsd,
    });

  const gates = createTurnGates({
    userId,
    chatId,
    readAvailableMicroUsd: io.readAvailableMicroUsd,
    readTurn: () => ({
      spentMicroUsd: spentMicroUsd(),
      runningStepMicroUsd,
      price: currentPrice,
    }),
    claim,
  });

  const planStep: TurnBudget["planStep"] = async ({
    stepNumber,
    steps,
    modelId,
    keepsTools,
  }) => {
    isLastStepBalanceCapped = false;
    // The step about to run reads the results of the last step's lookups.
    const incomingMicroUsd = gates.takeIncomingResultsMicroUsd();
    try {
      const available = await io.readAvailableMicroUsd();
      if (available === null) {
        return { isFinalForced: false };
      }
      const price = await io.readPrice(modelId);
      const stepCosts = steps.map((step) =>
        Math.ceil(stepCostUsd(step, price) * MICRO_USD)
      );
      finishedStepsMicroUsd = stepCosts.reduce((sum, cost) => sum + cost, 0);
      currentPrice = price;
      const lastStep = steps.at(-1);
      const nextStepMicroUsd = lastStep
        ? Math.ceil(
            nextStepCostUsd({
              step: lastStep,
              price,
              keepsCache: keepsTools,
            }) * MICRO_USD
          )
        : 0;
      runningStepMicroUsd = nextStepMicroUsd + incomingMicroUsd;
      expectedClaimMicroUsd = expectedStepClaimMicroUsd(
        price,
        runningStepMicroUsd
      );
      ceilingClaimMicroUsd = stepClaimMicroUsd(price);

      const spent = spentMicroUsd();
      const others = await claim(spent, available);
      const remaining = Math.max(
        0,
        available - others.expectedMicroUsd - spent
      );
      // Without the tools the final step pays the cached prefix again, once.
      const uncachedExtraMicroUsd =
        lastStep && !keepsTools
          ? Math.ceil(uncachedExtraUsd(lastStep, price) * MICRO_USD)
          : 0;
      const isFinalForced =
        stepNumber > 0 &&
        remaining <=
          TOOL_ROUND_RESERVE_STEPS * nextStepMicroUsd +
            incomingMicroUsd +
            uncachedExtraMicroUsd;
      // The cap alone counts on the others spending all their steps may.
      const capRemaining = Math.max(
        0,
        available - others.ceilingMicroUsd - spent - incomingMicroUsd
      );
      const cap = outputCap(capRemaining, price);
      const logged = {
        userId,
        chatId,
        modelId,
        stepNumber,
        spentMicroUsd: spent,
      };

      if (isFinalForced) {
        isFinalStepForced = true;
        console.info("[turn-budget] answer forced", {
          ...logged,
          remainingMicroUsd: remaining,
          otherTurnsMicroUsd: others.expectedMicroUsd,
        });
      }
      isLastStepBalanceCapped = cap?.isBalanceCap ?? false;
      if (cap?.isBalanceCap && !isCapLogged) {
        isCapLogged = true;
        console.info("[turn-budget] output capped", {
          ...logged,
          remainingMicroUsd: capRemaining,
          otherTurnsMicroUsd: others.ceilingMicroUsd,
          maxOutputTokens: cap.maxOutputTokens,
        });
      }
      return { isFinalForced, maxOutputTokens: cap?.maxOutputTokens };
    } catch (error) {
      console.warn("[turn-budget] step not planned", { userId, chatId, error });
      return { isFinalForced: false };
    }
  };

  return {
    planStep,
    hasForcedFinalStep: () => isFinalStepForced,
    wasLastStepBalanceCapped: () => isLastStepBalanceCapped,
    reserveImage: gates.reserveImage,
    reserveSearch: gates.reserveSearch,
    release: io.release,
  };
}
