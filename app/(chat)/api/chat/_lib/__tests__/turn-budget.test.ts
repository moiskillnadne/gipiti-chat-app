import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createTurnBudget,
  type TurnBudgetDeps,
} from "@/app/(chat)/api/chat/_lib/turn-budget";
import type { TurnModelPrice } from "@/app/(chat)/api/chat/_lib/turn-budget-pricing";
import {
  createMemorySpendBackend,
  createTurnSpendLedger,
  type TurnSpendLedger,
} from "@/server/modules/billing/turn-spend";

// The real balance and FX reads open a database; the tests inject their own.
vi.mock("@/server/modules/billing/balance", () => ({ getBalance: vi.fn() }));
vi.mock("@/server/modules/billing/fx", () => ({ getCurrencyPricing: vi.fn() }));

const FX_RATE = 83;
const PRICE: TurnModelPrice = {
  inputUsdPerToken: 0.000_005,
  outputUsdPerToken: 0.000_025,
  maxOutputUsdPerToken: 0.000_025,
  cacheWritePremiumUsdPerToken: 0,
  cacheReadDiscountUsdPerToken: 0,
  maxOutputTokens: 64_000,
};
const MODEL_ID = "anthropic/test";

/** A balance in RUB kopecks. */
const balanceOf = (totalMinor: number): TurnBudgetDeps["getBalance"] =>
  vi.fn(async () => ({
    currencyCode: "RUB",
    subscriptionAmount: 0,
    topupAmount: totalMinor,
    total: totalMinor,
  }));

const step = (costUsd: string, cacheWriteTokens = 0, cacheReadTokens = 0) => ({
  usage: {
    inputTokens: 10,
    inputTokenDetails: {
      noCacheTokens: 10,
      cacheReadTokens,
      cacheWriteTokens,
    },
    outputTokens: 5,
    outputTokenDetails: { textTokens: 5, reasoningTokens: 0 },
    totalTokens: 15,
  },
  providerMetadata: { gateway: { cost: costUsd } },
});

const buildLedger = (): TurnSpendLedger =>
  createTurnSpendLedger({ backend: createMemorySpendBackend() });

const buildBudget = ({
  totalMinor,
  ledger = buildLedger(),
  claimId = "claim-1",
  getBalance,
  imageSpendUsd = () => 0,
  price = PRICE,
  fxRate = FX_RATE,
}: {
  totalMinor: number;
  ledger?: TurnSpendLedger;
  claimId?: string;
  getBalance?: TurnBudgetDeps["getBalance"];
  imageSpendUsd?: () => number;
  price?: TurnModelPrice;
  fxRate?: number | null;
}) =>
  createTurnBudget({
    userId: "user-1",
    chatId: "chat-1",
    claimId,
    ttlMs: 800_000,
    readImageSpendUsd: imageSpendUsd,
    deps: {
      getBalance: getBalance ?? balanceOf(totalMinor),
      getCurrencyPricing: async () => ({ minorUnits: 2, fxRate }),
      readModelPrice: async () => price,
      ledger,
    },
  });

describe("turn budget", () => {
  beforeEach(() => {
    vi.spyOn(console, "info").mockImplementation(vi.fn());
    vi.spyOn(console, "warn").mockImplementation(vi.fn());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("planStep", () => {
    it("neither forces nor caps a turn with a rich balance", async () => {
      const budget = buildBudget({ totalMinor: 1_000_000 });

      const plan = await budget.planStep({
        stepNumber: 1,
        steps: [step("0.1")],
        modelId: MODEL_ID,
        keepsTools: true,
      });

      expect(plan).toEqual({
        isFinalForced: false,
        maxOutputTokens: undefined,
      });
      expect(budget.hasForcedFinalStep()).toBe(false);
    });

    it("forces the answer when the money does not cover two more steps", async () => {
      // Arrange: 50 RUB is about $0.40; after a $0.15 step $0.25 is left.
      const budget = buildBudget({ totalMinor: 5000 });

      // Act
      const plan = await budget.planStep({
        stepNumber: 1,
        steps: [step("0.15")],
        modelId: MODEL_ID,
        keepsTools: true,
      });

      // Assert
      expect(plan.isFinalForced).toBe(true);
      expect(budget.hasForcedFinalStep()).toBe(true);
    });

    it("never forces the first step", async () => {
      const budget = buildBudget({ totalMinor: 0 });

      const plan = await budget.planStep({
        stepNumber: 0,
        steps: [],
        modelId: MODEL_ID,
        keepsTools: true,
      });

      expect(plan.isFinalForced).toBe(false);
    });

    it("caps the output to what the money pays for", async () => {
      // 50 RUB / 83 / 1.5 = $0.401606, at $25 per million tokens.
      const budget = buildBudget({ totalMinor: 5000 });

      const plan = await budget.planStep({
        stepNumber: 0,
        steps: [],
        modelId: MODEL_ID,
        keepsTools: true,
      });

      expect(plan.maxOutputTokens).toBe(16_064);
      expect(budget.wasLastStepBalanceCapped()).toBe(true);
    });

    it("caps at the ceiling, not for the balance, under a huge model maximum", async () => {
      // 300 RUB is $2.41: 96 000 tokens at $25 per million.
      const budget = buildBudget({
        totalMinor: 30_000,
        price: { ...PRICE, maxOutputTokens: 1_000_000 },
      });

      const plan = await budget.planStep({
        stepNumber: 0,
        steps: [],
        modelId: MODEL_ID,
        keepsTools: true,
      });

      expect(plan.maxOutputTokens).toBe(64_000);
      expect(budget.wasLastStepBalanceCapped()).toBe(false);
    });

    it("sends a huge-output model no cap once 128 000 tokens are paid for", async () => {
      // 500 RUB is $4.02: 160 000 tokens at $25 per million.
      const budget = buildBudget({
        totalMinor: 50_000,
        price: { ...PRICE, maxOutputTokens: 1_000_000 },
      });

      const plan = await budget.planStep({
        stepNumber: 0,
        steps: [],
        modelId: MODEL_ID,
        keepsTools: true,
      });

      expect(plan.maxOutputTokens).toBeUndefined();
      expect(budget.wasLastStepBalanceCapped()).toBe(false);
    });

    it.each([
      // Tools kept: the prefix stays cached, $0.45 covers two $0.10 steps.
      [true, false],
      // Tools dropped: $0.30 more for the prefix, so $0.50 is needed.
      [false, true],
    ])(
      "with tools kept %s, forces after a cache-reading step: %s",
      async (keepsTools, isForced) => {
        // Arrange: 68.45 RUB is $0.55, so $0.45 is left after the step.
        const budget = buildBudget({
          totalMinor: 6845,
          price: { ...PRICE, cacheReadDiscountUsdPerToken: 0.000_003 },
        });

        // Act
        const plan = await budget.planStep({
          stepNumber: 1,
          steps: [step("0.1", 0, 100_000)],
          modelId: MODEL_ID,
          keepsTools,
        });

        // Assert
        expect(plan.isFinalForced).toBe(isForced);
      }
    );

    it("prices the cap at the highest output price", async () => {
      const budget = buildBudget({
        totalMinor: 5000,
        price: { ...PRICE, maxOutputUsdPerToken: 0.000_04 },
      });

      const plan = await budget.planStep({
        stepNumber: 0,
        steps: [],
        modelId: MODEL_ID,
        keepsTools: true,
      });

      expect(plan.maxOutputTokens).toBe(10_040);
    });

    it.each([
      // $0.30 of the step wrote the cache: the next one costs $0.05.
      [true, false],
      // Without the tools the cached prefix is lost: it costs $0.35 again.
      [false, true],
    ])(
      "with tools kept %s, forces after a cache-writing step: %s",
      async (keepsTools, isForced) => {
        // Arrange: 100 RUB is $0.80, so $0.45 is left after the step.
        const budget = buildBudget({
          totalMinor: 10_000,
          price: { ...PRICE, cacheWritePremiumUsdPerToken: 0.000_003 },
        });

        // Act
        const plan = await budget.planStep({
          stepNumber: 1,
          steps: [step("0.35", 100_000)],
          modelId: MODEL_ID,
          keepsTools,
        });

        // Assert
        expect(plan.isFinalForced).toBe(isForced);
      }
    );

    it("sets no limit without an FX rate", async () => {
      const budget = buildBudget({ totalMinor: 100, fxRate: null });

      const plan = await budget.planStep({
        stepNumber: 1,
        steps: [step("5")],
        modelId: MODEL_ID,
        keepsTools: true,
      });

      expect(plan).toStrictEqual({ isFinalForced: false });
    });

    it("never caps below the floor", async () => {
      const budget = buildBudget({ totalMinor: 100 });

      const plan = await budget.planStep({
        stepNumber: 0,
        steps: [],
        modelId: MODEL_ID,
        keepsTools: true,
      });

      expect(plan.maxOutputTokens).toBe(8000);
    });

    it("counts the images made and not yet charged", async () => {
      const budget = buildBudget({
        totalMinor: 5000,
        imageSpendUsd: () => 0.3,
      });

      const plan = await budget.planStep({
        stepNumber: 1,
        steps: [step("0.06")],
        modelId: MODEL_ID,
        keepsTools: true,
      });

      expect(plan.isFinalForced).toBe(true);
    });

    it("sets no limit when the balance cannot be read", async () => {
      const budget = buildBudget({
        totalMinor: 0,
        getBalance: vi.fn().mockRejectedValue(new Error("db down")),
      });

      const plan = await budget.planStep({
        stepNumber: 3,
        steps: [step("5")],
        modelId: MODEL_ID,
        keepsTools: true,
      });

      expect(plan).toEqual({ isFinalForced: false });
      expect(console.warn).toHaveBeenCalledWith(
        "[turn-budget] balance read failed",
        expect.anything()
      );
      expect((await budget.reserveImage()).isAllowed).toBe(true);
    });
  });

  describe("reserveImage", () => {
    const reserveTen = (totalMinor: number) => {
      const budget = buildBudget({ totalMinor });
      return Promise.all(
        Array.from({ length: 10 }, () => budget.reserveImage())
      );
    };

    it("lets at most four of ten parallel calls through", async () => {
      const reservations = await reserveTen(1_000_000);

      expect(reservations.filter((item) => item.isAllowed)).toHaveLength(4);
      expect(reservations.at(-1)).toEqual({
        isAllowed: false,
        reason: "limit",
      });
    });

    it("lets two through on a 50 RUB balance", async () => {
      const reservations = await reserveTen(5000);

      expect(reservations.filter((item) => item.isAllowed)).toHaveLength(2);
      expect(reservations.at(-1)).toEqual({
        isAllowed: false,
        reason: "balance",
      });
    });

    it("counts a settled image by its real cost only", async () => {
      // Arrange
      let imageSpend = 0;
      const budget = buildBudget({
        totalMinor: 5000,
        imageSpendUsd: () => imageSpend,
      });

      // Act: the first image turned out to cost nothing.
      const first = await budget.reserveImage();
      const second = await budget.reserveImage();
      if (first.isAllowed) {
        first.settle();
        first.settle();
      }
      const third = await budget.reserveImage();
      imageSpend = 0.3;
      const fourth = await budget.reserveImage();

      // Assert
      expect(second.isAllowed).toBe(true);
      expect(third.isAllowed).toBe(true);
      expect(fourth.isAllowed).toBe(false);
    });
  });

  describe("a running step", () => {
    it("counts as spent for an image asked for during it", async () => {
      // Arrange: 50 RUB is $0.40; a $0.20 step leaves $0.20.
      const budget = buildBudget({ totalMinor: 5000 });
      await budget.planStep({
        stepNumber: 1,
        steps: [step("0.2")],
        modelId: MODEL_ID,
        keepsTools: true,
      });

      // Act
      const image = await budget.reserveImage();

      // Assert
      expect(image).toEqual({ isAllowed: false, reason: "balance" });
    });
  });

  describe("an image after a step that wrote the cache", () => {
    it("is checked against what the next step is expected to cost", async () => {
      // Arrange: 200 RUB is $1.61; a $1.00 step, $0.80 of it the cache write.
      const budget = buildBudget({
        totalMinor: 20_000,
        price: { ...PRICE, cacheWritePremiumUsdPerToken: 0.000_004 },
      });
      await budget.planStep({
        stepNumber: 1,
        steps: [step("1", 200_000)],
        modelId: MODEL_ID,
        keepsTools: true,
      });

      // Act
      const image = await budget.reserveImage();

      // Assert
      expect(image.isAllowed).toBe(true);
    });
  });

  describe("two turns of one user", () => {
    it("leave each other room under a huge model maximum", async () => {
      // Arrange: 999 RUB at 80.
      const ledger = buildLedger();
      const buildTurn = (claimId: string) =>
        buildBudget({
          totalMinor: 99_900,
          fxRate: 80,
          price: { ...PRICE, maxOutputTokens: 1_000_000 },
          ledger,
          claimId,
        });
      const first = buildTurn("a");
      const second = buildTurn("b");
      await first.planStep({
        stepNumber: 0,
        steps: [],
        modelId: MODEL_ID,
        keepsTools: true,
      });

      // Act
      const plan = await second.planStep({
        stepNumber: 1,
        steps: [step("0.5")],
        modelId: MODEL_ID,
        keepsTools: true,
      });
      const image = await second.reserveImage();

      // Assert
      // Not forced, and enough is left for no cap at all.
      expect(plan).toEqual({ isFinalForced: false });
      expect(image.isAllowed).toBe(true);
    });

    it("see each other's spending", async () => {
      // Arrange
      const ledger = buildLedger();
      const first = buildBudget({ totalMinor: 5000, ledger, claimId: "a" });
      const second = buildBudget({ totalMinor: 5000, ledger, claimId: "b" });

      // Act: the first turn's capped step claims all the free money.
      await first.planStep({
        stepNumber: 0,
        steps: [],
        modelId: MODEL_ID,
        keepsTools: true,
      });
      const image = await second.reserveImage();
      await first.release();
      const imageAfterRelease = await second.reserveImage();

      // Assert
      expect(image).toEqual({ isAllowed: false, reason: "balance" });
      expect(imageAfterRelease.isAllowed).toBe(true);
    });
  });

  describe("release", () => {
    const readOthers = (ledger: TurnSpendLedger) =>
      ledger.claim({
        userId: "user-1",
        turnId: "probe",
        spentMicroUsd: 0,
        stepClaimMicroUsd: 0,
        availableMicroUsd: 0,
        ttlMs: 1000,
      });

    it("claims nothing afterwards", async () => {
      // Arrange
      const ledger = buildLedger();
      const budget = buildBudget({ totalMinor: 5000, ledger });

      // Act
      await budget.release();
      await budget.planStep({
        stepNumber: 0,
        steps: [],
        modelId: MODEL_ID,
        keepsTools: true,
      });
      await budget.reserveImage();

      // Assert
      expect(await readOthers(ledger)).toBe(0);
    });

    it("clears a claim that was in flight during the release", async () => {
      // Arrange
      const inner = buildLedger();
      let releasing: Promise<void> | undefined;
      const ledger: TurnSpendLedger = {
        claim: async (input) => {
          releasing = budget.release();
          await releasing;
          return await inner.claim(input);
        },
        clear: inner.clear,
      };
      const budget = buildBudget({ totalMinor: 5000, ledger });

      // Act
      await budget.planStep({
        stepNumber: 0,
        steps: [],
        modelId: MODEL_ID,
        keepsTools: true,
      });

      // Assert
      expect(await readOthers(inner)).toBe(0);
    });
  });
});
