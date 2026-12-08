import { API_USAGE_MARKUP } from "@/lib/billing/constants";
import { minorUnitsToUsd, usdToMinorUnits } from "@/lib/billing/money";
import {
  type ApiBudgetHoldStore,
  getDefaultApiBudgetHoldStore,
} from "./api-budget-holds";
import { getBalance } from "./balance";
import { getCurrencyPricing } from "./fx";
import { startOfMoscowMonth } from "./moscow-month";
import { sumApiKeySpendSince } from "./queries/sum-api-key-spend";

export type ApiBudgetReservation = {
  /** The most the request may cost, in provider USD before the markup. */
  budgetUsd: number;
  heldMinor: number;
  currencyCode: string;
  /** Idempotent, never rejects. Call it after the charge is written. */
  release: () => Promise<void>;
};

export type ReserveApiBudgetResult =
  | { kind: "reserved"; reservation: ApiBudgetReservation }
  /** The account has no Balance row. */
  | { kind: "no_balance" }
  /** No FX rate is cached for the currency. */
  | { kind: "pricing_unavailable" }
  | {
      kind: "insufficient_balance";
      availableMinor: number;
      requiredMinor: number;
      currencyCode: string;
    }
  | {
      kind: "key_limit_reached";
      limitMinor: number;
      /** What the key spent this month plus what its running requests hold. */
      spentMinor: number;
      currencyCode: string;
    }
  /** The hold store (Redis) failed. Nothing is held; the caller answers 503. */
  | { kind: "unavailable" }
  /**
   * The numbers changed under us on every attempt (other requests were being
   * charged). Nothing is held; the caller answers 429 with a short retry.
   */
  | { kind: "contended" };

export type ReserveApiBudgetInput = {
  userId: string;
  apiKeyId: string;
  /** `ApiKey.spendLimitMinor`; null = no monthly limit. */
  keySpendLimitMinor: number | null;
  /** Worst-case provider cost of the request in USD (before the markup). */
  wantedUsd: number;
  /** The least the request needs to be worth sending, in USD. */
  minimumUsd: number;
  /** How long the hold lives if it is never released. */
  ttlMs: number;
  now?: Date;
};

const MIN_HOLD_MINOR = 1;
const MAX_ATTEMPTS = 3;

const assertValidUsd = (name: string, value: number): void => {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${name} must be a finite, non-negative number: ${value}`);
  }
};

const assertValidTtl = (ttlMs: number): void => {
  if (!Number.isInteger(ttlMs) || ttlMs <= 0) {
    throw new Error(`ttlMs must be a positive integer: ${ttlMs}`);
  }
};

/**
 * Reserves the worst-case cost of a request made through an API key, so that
 * parallel requests cannot together spend more than the balance, nor more than
 * the key's monthly limit. Unlike the chat, which charges nothing when no FX
 * rate is cached, the API refuses: it must never forward a request it cannot
 * price. The hold is in minor units, at the API markup.
 *
 * The reserved `budgetUsd` is the held amount converted back, rounded down, so
 * a request kept within it is charged at most `heldMinor` at the FX rate of the
 * hold (`chargeUsage` reads the rate again).
 *
 * The balance and the key's spend are read BEFORE the hold, so a request that
 * is charged and released in between would be counted nowhere. After the hold
 * they are read again; the hold stands only if the balance did not drop and the
 * spend did not rise, otherwise it is released and the attempt repeats with
 * fresh numbers (3 attempts, then `contended`). This is enough because a request
 * that released before our hold committed its charge before releasing (charge,
 * then release), so the re-read after our hold sees it; a request that still
 * holds is counted by the script. A higher balance (a top-up) needs no retry.
 */
export const createApiBudgetReserver = ({
  holdStore,
}: {
  holdStore: () => ApiBudgetHoldStore;
}) => {
  const readKeySpend = async (apiKeyId: string, now: Date): Promise<number> => {
    const spentByKeyId = await sumApiKeySpendSince({
      keyIds: [apiKeyId],
      since: startOfMoscowMonth(now),
    });
    return spentByKeyId.get(apiKeyId) ?? 0;
  };

  const reserve = async ({
    userId,
    apiKeyId,
    keySpendLimitMinor,
    wantedUsd,
    minimumUsd,
    ttlMs,
    now = new Date(),
  }: ReserveApiBudgetInput): Promise<ReserveApiBudgetResult> => {
    assertValidUsd("wantedUsd", wantedUsd);
    assertValidUsd("minimumUsd", minimumUsd);
    assertValidTtl(ttlMs);

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const accountBalance = await getBalance(userId);
      if (!accountBalance) {
        return { kind: "no_balance" };
      }
      const { currencyCode } = accountBalance;

      const { minorUnits, fxRate } = await getCurrencyPricing(currencyCode);
      if (fxRate == null) {
        return { kind: "pricing_unavailable" };
      }

      const toMinor = (usdCost: number): number =>
        usdToMinorUnits({
          usdCost,
          fxRate,
          minorUnits,
          markup: API_USAGE_MARKUP,
        });
      const minimumMinor = Math.max(MIN_HOLD_MINOR, toMinor(minimumUsd));
      const wantedMinor = Math.max(minimumMinor, toMinor(wantedUsd));

      let keyRemainingMinor: number | null = null;
      let spentBeforeMinor = 0;
      if (keySpendLimitMinor !== null) {
        spentBeforeMinor = await readKeySpend(apiKeyId, now);
        keyRemainingMinor = keySpendLimitMinor - spentBeforeMinor;
        if (keyRemainingMinor <= 0) {
          return {
            kind: "key_limit_reached",
            limitMinor: keySpendLimitMinor,
            spentMinor: spentBeforeMinor,
            currencyCode,
          };
        }
      }

      const outcome = await holdStore().reserve({
        userId,
        apiKeyId,
        wantedMinor,
        minimumMinor,
        accountAvailableMinor: accountBalance.total,
        keyRemainingMinor,
        ttlMs,
      });

      if (outcome.kind === "unavailable") {
        return outcome;
      }
      if (outcome.kind === "short") {
        if (outcome.side === "account") {
          return {
            kind: "insufficient_balance",
            availableMinor: outcome.freeMinor,
            requiredMinor: minimumMinor,
            currencyCode,
          };
        }
        return {
          kind: "key_limit_reached",
          limitMinor: keySpendLimitMinor ?? 0,
          spentMinor: Math.max(
            0,
            (keySpendLimitMinor ?? 0) - outcome.freeMinor
          ),
          currencyCode,
        };
      }

      // Held. Read again: see the comment above for why this is enough.
      let isStillValid = false;
      try {
        const balanceAfter = await getBalance(userId);
        const spentAfterMinor =
          keySpendLimitMinor === null ? 0 : await readKeySpend(apiKeyId, now);
        isStillValid =
          balanceAfter !== null &&
          balanceAfter.total >= accountBalance.total &&
          spentAfterMinor <= spentBeforeMinor;
      } catch (error) {
        // Never leave a hold behind when the re-read itself fails.
        await outcome.release();
        throw error;
      }
      if (!isStillValid) {
        await outcome.release();
        continue;
      }

      return {
        kind: "reserved",
        reservation: {
          budgetUsd: minorUnitsToUsd({
            minorAmount: outcome.heldMinor,
            fxRate,
            minorUnits,
            markup: API_USAGE_MARKUP,
          }),
          heldMinor: outcome.heldMinor,
          currencyCode,
          release: outcome.release,
        },
      };
    }

    return { kind: "contended" };
  };

  return { reserve };
};

const defaultReserver = createApiBudgetReserver({
  holdStore: getDefaultApiBudgetHoldStore,
});

export const reserveApiBudget = (
  input: ReserveApiBudgetInput
): Promise<ReserveApiBudgetResult> => defaultReserver.reserve(input);
