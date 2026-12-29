import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createTurnBudget } from "@/app/(chat)/api/chat/_lib/turn-budget";
import type { TurnBudgetDeps } from "@/app/(chat)/api/chat/_lib/turn-budget-io";
import type { TurnModelPrice } from "@/app/(chat)/api/chat/_lib/turn-budget-pricing";
import {
  NO_OTHER_CLAIMS,
  type OtherTurnsClaims,
  type TurnSpendLedger,
} from "@/server/modules/billing/turn-spend";
import { TimeoutError, withTimeout } from "@/server/with-timeout";

// The real balance and FX reads open a database; the tests inject their own.
vi.mock("@/server/modules/billing/balance", () => ({ getBalance: vi.fn() }));
vi.mock("@/server/modules/billing/fx", () => ({ getCurrencyPricing: vi.fn() }));

const PRICE: TurnModelPrice = {
  inputUsdPerToken: 0.000_005,
  outputUsdPerToken: 0.000_025,
  maxOutputUsdPerToken: 0.000_025,
  cacheWritePremiumUsdPerToken: 0,
  cacheReadDiscountUsdPerToken: 0,
  maxOutputTokens: 64_000,
};

const hang = <Value>(): Promise<Value> =>
  new Promise<Value>(() => {
    // Never settles.
  });

const getBalance: TurnBudgetDeps["getBalance"] = async () => ({
  currencyCode: "RUB",
  subscriptionAmount: 0,
  topupAmount: 5000,
  total: 5000,
});

const buildBudget = (deps: Partial<TurnBudgetDeps>) =>
  createTurnBudget({
    userId: "user-1",
    chatId: "chat-1",
    claimId: "claim-1",
    ttlMs: 800_000,
    readImageSpendUsd: () => 0,
    deps: {
      getBalance,
      getCurrencyPricing: async () => ({ minorUnits: 2, fxRate: 83 }),
      readModelPrice: async () => PRICE,
      ledger: {
        claim: async () => NO_OTHER_CLAIMS,
        clear: () => Promise.resolve(),
      },
      ...deps,
    },
  });

const planFirstStep = (budget: ReturnType<typeof buildBudget>) =>
  budget.planStep({
    stepNumber: 0,
    steps: [],
    modelId: "anthropic/test",
    keepsTools: true,
  });

describe("turn budget I/O", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "info").mockImplementation(vi.fn());
    vi.spyOn(console, "warn").mockImplementation(vi.fn());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("rejects a promise that takes too long", async () => {
    const result = withTimeout(hang(), 1000).catch((error) => error);

    await vi.advanceTimersByTimeAsync(1000);

    expect(await result).toBeInstanceOf(TimeoutError);
  });

  it("plans with no limit when the balance read hangs", async () => {
    const plan = planFirstStep(buildBudget({ getBalance: () => hang() }));

    await vi.advanceTimersByTimeAsync(1500);

    expect(await plan).toEqual({ isFinalForced: false });
    expect(console.warn).toHaveBeenCalledWith(
      "[turn-budget] balance read failed",
      expect.anything()
    );
  });

  it("counts no other turns when the ledger hangs", async () => {
    const plan = planFirstStep(
      buildBudget({
        ledger: { claim: () => hang(), clear: () => Promise.resolve() },
      })
    );

    await vi.advanceTimersByTimeAsync(1000);

    expect(await plan).toEqual({
      isFinalForced: false,
      maxOutputTokens: 16_064,
    });
    expect(console.warn).toHaveBeenCalledWith(
      "[turn-budget] ledger unavailable",
      expect.anything()
    );
  });

  it("sets no cap when the price read hangs", async () => {
    const plan = planFirstStep(buildBudget({ readModelPrice: () => hang() }));

    await vi.advanceTimersByTimeAsync(1500);

    expect(await plan).toEqual({
      isFinalForced: false,
      maxOutputTokens: undefined,
    });
  });

  it("clears a claim that lands after the timeout and the release", async () => {
    // Arrange
    const landed = Promise.withResolvers<OtherTurnsClaims>();
    const clear = vi.fn<TurnSpendLedger["clear"]>(() => Promise.resolve());
    const budget = buildBudget({
      ledger: { claim: () => landed.promise, clear },
    });

    // Act
    const plan = planFirstStep(budget);
    await vi.advanceTimersByTimeAsync(1000);
    await plan;
    await budget.release();
    landed.resolve(NO_OTHER_CLAIMS);
    await vi.advanceTimersByTimeAsync(0);

    // Assert: once by the release, once by the late claim.
    expect(clear).toHaveBeenCalledTimes(2);
  });
});
