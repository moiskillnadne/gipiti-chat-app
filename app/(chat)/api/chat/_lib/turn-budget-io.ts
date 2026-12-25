import { USAGE_MARKUP } from "@/lib/billing/constants";
import { minorUnitsToUsd } from "@/lib/billing/money";
import { getBalance } from "@/server/modules/billing/balance";
import {
  type CurrencyPricing,
  getCurrencyPricing,
} from "@/server/modules/billing/fx";
import {
  getTurnSpendLedger,
  NO_OTHER_CLAIMS,
  type OtherTurnsClaims,
  type TurnSpendLedger,
} from "@/server/modules/billing/turn-spend";
import {
  MICRO_USD,
  readGatewayModelPrice,
  type TurnModelPrice,
} from "./turn-budget-pricing";

// Everything `turn-budget.ts` reads and writes. The stream waits on each call,
// so each is bounded: a slow or hung one counts as a failed one.

/** The first token must not wait for a slow catalog fetch or database. */
const MODEL_PRICE_TIMEOUT_MS = 1500;
const BALANCE_TIMEOUT_MS = 1500;
/** The shared Redis client retries for seconds and can hang. */
const LEDGER_TIMEOUT_MS = 1000;

export class TurnBudgetTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`No answer in ${timeoutMs} ms`);
    this.name = "TurnBudgetTimeoutError";
  }
}

/** `promise`, or a rejection once `timeoutMs` has passed. */
export const withTimeout = async <Value>(
  promise: Promise<Value>,
  timeoutMs: number
): Promise<Value> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new TurnBudgetTimeoutError(timeoutMs)),
      timeoutMs
    );
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
};

export type TurnBudgetDeps = {
  getBalance: typeof getBalance;
  getCurrencyPricing: (currencyCode: string) => Promise<CurrencyPricing>;
  readModelPrice: (gatewayModelId: string) => Promise<TurnModelPrice | null>;
  ledger: TurnSpendLedger;
};

export function createTurnBudgetIo({
  userId,
  chatId,
  claimId,
  ttlMs,
  deps,
}: {
  userId: string;
  chatId: string;
  claimId: string;
  ttlMs: number;
  deps?: Partial<TurnBudgetDeps>;
}) {
  const {
    getBalance: readBalance = getBalance,
    getCurrencyPricing: readCurrencyPricing = getCurrencyPricing,
    readModelPrice = readGatewayModelPrice,
    ledger = getTurnSpendLedger(),
  } = deps ?? {};

  let currencyPricing: CurrencyPricing | undefined;
  let isReleased = false;

  const readAvailable = async (): Promise<number | null> => {
    const balance = await readBalance(userId);
    if (!balance) {
      return null;
    }
    currencyPricing ??= await readCurrencyPricing(balance.currencyCode);
    const { fxRate, minorUnits } = currencyPricing;
    // Without a rate the turn cannot be charged either.
    if (fxRate === null) {
      currencyPricing = undefined;
      return null;
    }
    const availableUsd = minorUnitsToUsd({
      minorAmount: balance.total,
      fxRate,
      minorUnits,
      markup: USAGE_MARKUP,
    });
    return Math.floor(availableUsd * MICRO_USD);
  };

  const clearClaim = (): Promise<void> =>
    ledger.clear({ userId, turnId: claimId });

  return {
    /** What the balance pays for now, or null when that cannot be told. */
    readAvailableMicroUsd: async (): Promise<number | null> => {
      try {
        return await withTimeout(readAvailable(), BALANCE_TIMEOUT_MS);
      } catch (error) {
        console.warn("[turn-budget] balance read failed", {
          userId,
          chatId,
          error,
        });
        return null;
      }
    },

    readPrice: async (modelId: string): Promise<TurnModelPrice | null> => {
      try {
        return await withTimeout(
          readModelPrice(modelId),
          MODEL_PRICE_TIMEOUT_MS
        );
      } catch (error) {
        console.warn("[turn-budget] price read failed", {
          chatId,
          modelId,
          error,
        });
        return null;
      }
    },

    /** Write this turn's claim; returns what the other turns hold. */
    claim: async (input: {
      spentMicroUsd: number;
      expectedStepMicroUsd: number;
      ceilingStepMicroUsd: number;
      availableMicroUsd: number;
    }): Promise<OtherTurnsClaims> => {
      if (isReleased) {
        return NO_OTHER_CLAIMS;
      }
      const writeClaim = async (): Promise<OtherTurnsClaims> => {
        const others = await ledger.claim({
          ...input,
          userId,
          turnId: claimId,
          ttlMs,
        });
        // Released while the claim was in flight: it must not outlive the
        // turn. Inside the raced promise, so a late claim is cleared too.
        if (isReleased) {
          await clearClaim();
        }
        return others;
      };
      try {
        return await withTimeout(writeClaim(), LEDGER_TIMEOUT_MS);
      } catch (error) {
        console.warn("[turn-budget] ledger unavailable", { userId, error });
        return NO_OTHER_CLAIMS;
      }
    },

    /** Drop the claim; nothing is claimed afterwards. Never rejects. */
    release: async (): Promise<void> => {
      isReleased = true;
      await clearClaim();
    },
  };
}
