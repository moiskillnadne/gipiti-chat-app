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
    };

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

const assertValidUsd = (name: string, value: number): void => {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${name} must be a finite, non-negative number: ${value}`);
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
 * a request kept within it is charged at most `heldMinor`.
 */
export const createApiBudgetReserver = ({
  holdStore,
}: {
  holdStore: () => ApiBudgetHoldStore;
}) => {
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
    if (keySpendLimitMinor !== null) {
      const spentByKeyId = await sumApiKeySpendSince({
        keyIds: [apiKeyId],
        since: startOfMoscowMonth(now),
      });
      const spentMinor = spentByKeyId.get(apiKeyId) ?? 0;
      keyRemainingMinor = keySpendLimitMinor - spentMinor;
      if (keyRemainingMinor <= 0) {
        return {
          kind: "key_limit_reached",
          limitMinor: keySpendLimitMinor,
          spentMinor,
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
        spentMinor: Math.max(0, (keySpendLimitMinor ?? 0) - outcome.freeMinor),
        currencyCode,
      };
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
  };

  return { reserve };
};

const defaultReserver = createApiBudgetReserver({
  holdStore: getDefaultApiBudgetHoldStore,
});

export const reserveApiBudget = (
  input: ReserveApiBudgetInput
): Promise<ReserveApiBudgetResult> => defaultReserver.reserve(input);
