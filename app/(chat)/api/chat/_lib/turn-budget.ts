import type {
  ImageGenerationGate,
  ImageReservation,
} from "@/lib/ai/tools/generate-image";
import {
  CHAT_IMAGE_COST_ESTIMATE_USD,
  MAX_GENERATED_IMAGES_PER_TURN,
  TOOL_ROUND_RESERVE_STEPS,
} from "@/lib/billing/constants";
import { createTurnBudgetIo, type TurnBudgetDeps } from "./turn-budget-io";
import {
  type BudgetStep,
  MICRO_USD,
  nextStepCostUsd,
  outputCap,
  stepClaimMicroUsd,
  stepCostUsd,
  uncachedExtraUsd,
} from "./turn-budget-pricing";

export type { TurnBudgetDeps } from "./turn-budget-io";

export type TurnStepPlan = {
  isFinalForced: boolean;
  maxOutputTokens?: number;
};

export type TurnBudget = ImageGenerationGate & {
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

const IMAGE_ESTIMATE_MICRO_USD = Math.ceil(
  CHAT_IMAGE_COST_ESTIMATE_USD * MICRO_USD
);

/**
 * Keeps one text turn's cost near the user's balance. The balance is read again
 * before every step (web search charges it mid-turn, other turns charge it when
 * they end); what this turn has spent and not yet been charged, and what the
 * user's other running turns have claimed, are taken off it. Without balance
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
  /** What the step after the last finished one is expected to cost. */
  let nextStepMicroUsd = 0;
  let currentStepClaimMicroUsd = 0;
  /** Images being generated: estimated until their real cost is known. */
  let reservedImagesMicroUsd = 0;
  let imageCount = 0;
  let reservationQueue: Promise<unknown> = Promise.resolve();
  let isFinalStepForced = false;
  let isLastStepBalanceCapped = false;
  let isCapLogged = false;

  const spentMicroUsd = (): number =>
    finishedStepsMicroUsd +
    Math.ceil(readImageSpendUsd() * MICRO_USD) +
    reservedImagesMicroUsd;

  const claim = (spent: number, availableMicroUsd: number): Promise<number> =>
    io.claim({
      spentMicroUsd: spent,
      stepClaimMicroUsd: currentStepClaimMicroUsd,
      availableMicroUsd,
    });

  const planStep: TurnBudget["planStep"] = async ({
    stepNumber,
    steps,
    modelId,
    keepsTools,
  }) => {
    isLastStepBalanceCapped = false;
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
      currentStepClaimMicroUsd = stepClaimMicroUsd(price);

      const spent = spentMicroUsd();
      const others = await claim(spent, available);
      const remaining = Math.max(0, available - others - spent);
      const lastStep = steps.at(-1);
      nextStepMicroUsd = lastStep
        ? Math.ceil(
            nextStepCostUsd({
              step: lastStep,
              price,
              keepsCache: keepsTools,
            }) * MICRO_USD
          )
        : 0;
      // Without the tools the final step pays the cached prefix again, once.
      const uncachedExtraMicroUsd =
        lastStep && !keepsTools
          ? Math.ceil(uncachedExtraUsd(lastStep, price) * MICRO_USD)
          : 0;
      const isFinalForced =
        stepNumber > 0 &&
        remaining <=
          TOOL_ROUND_RESERVE_STEPS * nextStepMicroUsd + uncachedExtraMicroUsd;
      const cap = outputCap(remaining, price);
      const logged = {
        userId,
        chatId,
        modelId,
        stepNumber,
        remainingMicroUsd: remaining,
        spentMicroUsd: spent,
        otherTurnsMicroUsd: others,
      };

      if (isFinalForced) {
        isFinalStepForced = true;
        console.info("[turn-budget] answer forced", logged);
      }
      isLastStepBalanceCapped = cap?.isBalanceCap ?? false;
      if (cap?.isBalanceCap && !isCapLogged) {
        isCapLogged = true;
        console.info("[turn-budget] output capped", {
          ...logged,
          maxOutputTokens: cap.maxOutputTokens,
        });
      }
      return { isFinalForced, maxOutputTokens: cap?.maxOutputTokens };
    } catch (error) {
      console.warn("[turn-budget] step not planned", { userId, chatId, error });
      return { isFinalForced: false };
    }
  };

  const refuseImage = (reason: "limit" | "balance"): ImageReservation => {
    console.info("[turn-budget] image refused", { userId, chatId, reason });
    return { isAllowed: false, reason };
  };

  const takeImage = (): ImageReservation => {
    imageCount += 1;
    reservedImagesMicroUsd += IMAGE_ESTIMATE_MICRO_USD;
    let isSettled = false;
    return {
      isAllowed: true,
      settle: () => {
        if (!isSettled) {
          isSettled = true;
          reservedImagesMicroUsd -= IMAGE_ESTIMATE_MICRO_USD;
        }
      },
    };
  };

  const decideImage = async (): Promise<ImageReservation> => {
    if (imageCount >= MAX_GENERATED_IMAGES_PER_TURN) {
      return refuseImage("limit");
    }
    try {
      const available = await io.readAvailableMicroUsd();
      if (available !== null) {
        const spent = spentMicroUsd() + IMAGE_ESTIMATE_MICRO_USD;
        const others = await claim(spent, available);
        // Tools run before their step is finished, so its cost is not known
        // yet: assume it is what the next step was expected to cost.
        if (available - others - spent - nextStepMicroUsd < 0) {
          await claim(spentMicroUsd(), available);
          return refuseImage("balance");
        }
      }
    } catch (error) {
      console.warn("[turn-budget] image not checked", {
        userId,
        chatId,
        error,
      });
    }
    return takeImage();
  };

  return {
    planStep,
    hasForcedFinalStep: () => isFinalStepForced,
    wasLastStepBalanceCapped: () => isLastStepBalanceCapped,
    // One at a time: parallel tool calls must not all pass the same check.
    reserveImage: () => {
      const reservation = reservationQueue.then(decideImage);
      reservationQueue = reservation.catch(() => {
        // The caller of this reservation gets the failure; the next one runs.
      });
      return reservation;
    },
    release: io.release,
  };
}
