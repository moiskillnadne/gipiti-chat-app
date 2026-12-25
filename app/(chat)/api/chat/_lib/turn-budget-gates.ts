import type {
  ImageGenerationGate,
  ImageReservation,
} from "@/lib/ai/tools/generate-image";
import type { SearchGate, SearchReservation } from "@/lib/ai/tools/search-gate";
import {
  CHAT_IMAGE_COST_ESTIMATE_USD,
  MAX_GENERATED_IMAGES_PER_TURN,
} from "@/lib/billing/constants";
import type { OtherTurnsClaims } from "@/server/modules/billing/turn-spend";
import {
  answerReserveMicroUsd,
  lookupResultsMicroUsd,
  MICRO_USD,
  type TurnModelPrice,
} from "./turn-budget-pricing";

// What the tools of a turn must ask before they spend, for `turn-budget.ts`.

const IMAGE_ESTIMATE_MICRO_USD = Math.ceil(
  CHAT_IMAGE_COST_ESTIMATE_USD * MICRO_USD
);

/** The turn as the gates see it while a step runs. */
type RunningTurn = {
  /** Finished steps and images, not yet charged. */
  spentMicroUsd: number;
  /** What the running step is expected to cost. */
  runningStepMicroUsd: number;
  price: TurnModelPrice | null;
};

export type TurnGates = ImageGenerationGate &
  SearchGate & {
    /** The estimated cost of the images being generated. */
    reservedImagesMicroUsd: () => number;
    /**
     * What the next step will pay to read the results of the lookups allowed
     * since the last call; they are not counted again afterwards.
     */
    takeIncomingResultsMicroUsd: () => number;
  };

export function createTurnGates({
  userId,
  chatId,
  readAvailableMicroUsd,
  readTurn,
  claim,
}: {
  userId: string;
  chatId: string;
  readAvailableMicroUsd: () => Promise<number | null>;
  readTurn: () => RunningTurn;
  /** Write the turn's claim; returns what the other turns claim. */
  claim: (
    spentMicroUsd: number,
    availableMicroUsd: number
  ) => Promise<OtherTurnsClaims>;
}): TurnGates {
  /** Images being generated: estimated until their real cost is known. */
  let reservedImagesMicroUsd = 0;
  let imageCount = 0;
  let lookupCount = 0;
  /** Fees of allowed lookups that are not yet charged. */
  let unsettledFeesMicroUsd = 0;
  let incomingResultsMicroUsd = 0;
  let reservationQueue: Promise<unknown> = Promise.resolve();

  // One at a time: parallel tool calls must not all pass the same check.
  const enqueue = <Reservation>(
    decide: () => Promise<Reservation>
  ): Promise<Reservation> => {
    const reservation = reservationQueue.then(decide);
    reservationQueue = reservation.catch(() => {
      // The caller of this reservation gets the failure; the next one runs.
    });
    return reservation;
  };

  const settleOnce = <Args extends unknown[]>(
    undo: (...args: Args) => void
  ): ((...args: Args) => void) => {
    let isSettled = false;
    return (...args) => {
      if (!isSettled) {
        isSettled = true;
        undo(...args);
      }
    };
  };

  const refuseImage = (reason: "limit" | "balance"): ImageReservation => {
    console.info("[turn-budget] image refused", { userId, chatId, reason });
    return { isAllowed: false, reason };
  };

  const takeImage = (): ImageReservation => {
    imageCount += 1;
    reservedImagesMicroUsd += IMAGE_ESTIMATE_MICRO_USD;
    return {
      isAllowed: true,
      settle: settleOnce(() => {
        reservedImagesMicroUsd -= IMAGE_ESTIMATE_MICRO_USD;
      }),
    };
  };

  const decideImage = async (): Promise<ImageReservation> => {
    if (imageCount >= MAX_GENERATED_IMAGES_PER_TURN) {
      return refuseImage("limit");
    }
    try {
      // Read before the balance: a fee charged in between counts twice, not never.
      const feesMicroUsd = unsettledFeesMicroUsd;
      const available = await readAvailableMicroUsd();
      if (available !== null) {
        const spent = readTurn().spentMicroUsd + IMAGE_ESTIMATE_MICRO_USD;
        const others = await claim(spent, available);
        // Tools run before their step is finished, so its cost is not known
        // yet: assume it is what the step was expected to cost.
        const left = available - others.expectedMicroUsd - spent;
        const committedMicroUsd =
          readTurn().runningStepMicroUsd +
          feesMicroUsd +
          incomingResultsMicroUsd;
        if (left - committedMicroUsd < 0) {
          await claim(readTurn().spentMicroUsd, available);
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

  const isLookupAffordable = async (
    lookupMicroUsd: number
  ): Promise<boolean> => {
    // Read before the balance: a fee charged in between counts twice, not never.
    const feesMicroUsd = unsettledFeesMicroUsd;
    const available = await readAvailableMicroUsd();
    if (available === null) {
      return true;
    }
    const others = await claim(readTurn().spentMicroUsd, available);
    const { spentMicroUsd, runningStepMicroUsd, price } = readTurn();
    const committedMicroUsd =
      spentMicroUsd +
      runningStepMicroUsd +
      feesMicroUsd +
      incomingResultsMicroUsd +
      lookupMicroUsd +
      answerReserveMicroUsd(price);
    return available - others.expectedMicroUsd - committedMicroUsd >= 0;
  };

  const decideLookup = async ({
    feeUsd,
    resultTokens,
  }: {
    feeUsd: number;
    resultTokens: number;
  }): Promise<SearchReservation> => {
    const feeMicroUsd = Math.ceil(feeUsd * MICRO_USD);
    const resultsMicroUsd = lookupResultsMicroUsd(
      resultTokens,
      readTurn().price
    );
    // The first lookup of a turn always runs.
    if (lookupCount > 0) {
      try {
        if (!(await isLookupAffordable(feeMicroUsd + resultsMicroUsd))) {
          console.info("[turn-budget] search refused", { userId, chatId });
          return { isAllowed: false };
        }
      } catch (error) {
        console.warn("[turn-budget] search not checked", {
          userId,
          chatId,
          error,
        });
      }
    }
    lookupCount += 1;
    unsettledFeesMicroUsd += feeMicroUsd;
    incomingResultsMicroUsd += resultsMicroUsd;
    return {
      isAllowed: true,
      settle: settleOnce((isSuccessful: boolean) => {
        unsettledFeesMicroUsd -= feeMicroUsd;
        // A failed lookup returns an error: there is nothing to read.
        if (!isSuccessful) {
          incomingResultsMicroUsd -= resultsMicroUsd;
        }
      }),
    };
  };

  return {
    reserveImage: () => enqueue(decideImage),
    reserveSearch: (input) => enqueue(() => decideLookup(input)),
    reservedImagesMicroUsd: () => reservedImagesMicroUsd,
    takeIncomingResultsMicroUsd: () => {
      const incoming = incomingResultsMicroUsd;
      incomingResultsMicroUsd = 0;
      return incoming;
    },
  };
}
