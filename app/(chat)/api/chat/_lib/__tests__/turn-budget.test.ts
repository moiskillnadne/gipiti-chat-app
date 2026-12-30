import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createTurnBudget,
  type TurnBudgetDeps,
} from "@/app/(chat)/api/chat/_lib/turn-budget";
import type { TurnModelPrice } from "@/app/(chat)/api/chat/_lib/turn-budget-pricing";
import {
  createMemorySpendBackend,
  createTurnSpendLedger,
  NO_OTHER_CLAIMS,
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

/** Sonnet at the gateway: $2 input, $2.50 cache write, $10 output. */
const SONNET_PRICE: TurnModelPrice = {
  inputUsdPerToken: 0.000_002,
  outputUsdPerToken: 0.000_01,
  maxOutputUsdPerToken: 0.000_01,
  cacheWritePremiumUsdPerToken: 0.000_002_3,
  cacheReadDiscountUsdPerToken: 0.000_001_8,
  maxOutputTokens: 64_000,
};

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

    it("lets two through on an 18 RUB balance", async () => {
      // 18 RUB is $0.14: two images of $0.06, not three.
      const reservations = await reserveTen(1800);

      expect(reservations.filter((item) => item.isAllowed)).toHaveLength(2);
      expect(reservations.at(-1)).toEqual({
        isAllowed: false,
        reason: "balance",
      });
    });

    it("counts a settled image by its real cost only", async () => {
      // Arrange: 18 RUB is $0.14, room for two images of $0.06.
      let imageSpend = 0;
      const budget = buildBudget({
        totalMinor: 1800,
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
      // The other two settle at $0.10 in total, which leaves $0.04.
      if (second.isAllowed && third.isAllowed) {
        second.settle();
        third.settle();
      }
      imageSpend = 0.1;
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
      // Arrange: 50 RUB is $0.40.
      const ledger = buildLedger();
      const first = buildBudget({ totalMinor: 5000, ledger, claimId: "a" });
      const second = buildBudget({ totalMinor: 5000, ledger, claimId: "b" });

      // Act: a $0.20 step is expected to repeat, which leaves nothing.
      await first.planStep({
        stepNumber: 1,
        steps: [step("0.2")],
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

    it("leave the second its tools, with a floor-sized output cap", async () => {
      // Arrange: 40 RUB at Sonnet prices; the first turn's step may cost all.
      const ledger = buildLedger();
      const buildTurn = (claimId: string) =>
        buildBudget({ totalMinor: 4000, price: SONNET_PRICE, ledger, claimId });
      const first = buildTurn("a");
      const second = buildTurn("b");
      const firstPlan = await first.planStep({
        stepNumber: 0,
        steps: [],
        modelId: MODEL_ID,
        keepsTools: true,
      });

      // Act
      const opening = await second.planStep({
        stepNumber: 0,
        steps: [],
        modelId: MODEL_ID,
        keepsTools: true,
      });
      const following = await second.planStep({
        stepNumber: 1,
        steps: [step("0.01")],
        modelId: MODEL_ID,
        keepsTools: true,
      });

      // Assert
      expect(firstPlan.maxOutputTokens).toBe(32_128);
      expect(opening).toEqual({
        isFinalForced: false,
        maxOutputTokens: 8000,
      });
      expect(following).toEqual({
        isFinalForced: false,
        maxOutputTokens: 8000,
      });
      expect(second.hasForcedFinalStep()).toBe(false);
    });
  });

  describe("reserveSearch", () => {
    const SEARCH = { feeUsd: 0.005, resultTokens: 5000 };

    const searchSixAtOnce = async (totalMinor: number) => {
      const budget = buildBudget({ totalMinor, price: SONNET_PRICE });
      await budget.planStep({
        stepNumber: 0,
        steps: [],
        modelId: MODEL_ID,
        keepsTools: true,
      });
      const reservations = await Promise.all(
        Array.from({ length: 6 }, () => budget.reserveSearch(SEARCH))
      );
      return { budget, reservations };
    };

    const countAllowed = (reservations: { isAllowed: boolean }[]) =>
      reservations.filter((item) => item.isAllowed).length;

    it("lets two of six parallel searches through on 8 RUB", async () => {
      const { reservations } = await searchSixAtOnce(800);

      expect(countAllowed(reservations)).toBe(2);
      expect(console.info).toHaveBeenCalledWith(
        "[turn-budget] search refused",
        {
          userId: "user-1",
          chatId: "chat-1",
        }
      );
    });

    it("lets all of them through on a rich balance, changing nothing", async () => {
      const { budget, reservations } = await searchSixAtOnce(1_000_000);

      const plan = await budget.planStep({
        stepNumber: 1,
        steps: [step("0.01")],
        modelId: MODEL_ID,
        keepsTools: true,
      });

      expect(countAllowed(reservations)).toBe(6);
      expect(plan).toEqual({
        isFinalForced: false,
        maxOutputTokens: undefined,
      });
    });

    it("always lets the first lookup of a turn through", async () => {
      const budget = buildBudget({ totalMinor: 0 });

      expect((await budget.reserveSearch(SEARCH)).isAllowed).toBe(true);
      expect((await budget.reserveSearch(SEARCH)).isAllowed).toBe(false);
    });

    it("allows a lookup when the balance cannot be read", async () => {
      const budget = buildBudget({
        totalMinor: 0,
        getBalance: vi.fn().mockRejectedValue(new Error("db down")),
      });
      await budget.reserveSearch(SEARCH);

      expect((await budget.reserveSearch(SEARCH)).isAllowed).toBe(true);
    });

    /** A turn on 30 RUB whose first step allowed `searches` lookups. */
    const startTurnWith = async (searches: number) => {
      const budget = buildBudget({ totalMinor: 3000, price: SONNET_PRICE });
      const plan = (stepNumber: number, costs: string[]) =>
        budget.planStep({
          stepNumber,
          steps: costs.map((cost) => step(cost)),
          modelId: MODEL_ID,
          keepsTools: true,
        });
      await plan(0, []);
      for (let index = 0; index < searches; index++) {
        await budget.reserveSearch(SEARCH);
      }
      return plan;
    };

    it("counts the results the next step will read, once", async () => {
      // Arrange
      const without = await startTurnWith(0);
      const withSearches = await startTurnWith(2);

      // Act
      const secondWithout = await without(1, ["0.01"]);
      const secondWith = await withSearches(1, ["0.01"]);
      const thirdWithout = await without(2, ["0.01", "0.01"]);
      const thirdWith = await withSearches(2, ["0.01", "0.01"]);

      // Assert: $0.025 of reading is taken off the second step only.
      expect(secondWith.maxOutputTokens).toBe(
        (secondWithout.maxOutputTokens ?? 0) - 2500
      );
      expect(thirdWith.maxOutputTokens).toBe(thirdWithout.maxOutputTokens);
    });

    it("counts those results against two more steps", async () => {
      // Arrange: after a $0.075 step $0.166 is left; two more need $0.150.
      const without = await startTurnWith(0);
      const withSearches = await startTurnWith(2);

      // Act
      const planWithout = await without(1, ["0.075"]);
      const planWith = await withSearches(1, ["0.075"]);

      // Assert
      expect(planWithout.isFinalForced).toBe(false);
      expect(planWith.isFinalForced).toBe(true);
    });

    it("refuses an image the searches before it leave no money for", async () => {
      // Arrange: 14 RUB is $0.112; the image ($0.06) alone would fit, but not
      // after $0.07 of searches.
      const budget = buildBudget({ totalMinor: 1400, price: SONNET_PRICE });
      await budget.planStep({
        stepNumber: 0,
        steps: [],
        modelId: MODEL_ID,
        keepsTools: true,
      });
      const searches = await Promise.all(
        Array.from({ length: 4 }, () => budget.reserveSearch(SEARCH))
      );

      // Act
      const image = await budget.reserveImage();

      // Assert
      expect(countAllowed(searches)).toBe(4);
      expect(image).toEqual({ isAllowed: false, reason: "balance" });
    });

    it.each([
      // Charged and settled: the fee is off the balance, counted once.
      [true, true],
      // Charged but not settled yet: the fee is counted twice for a moment.
      [false, false],
    ])(
      "after a charge, settled %s, allows the next lookup: %s",
      async (isSettled, isAllowed) => {
        // Arrange: $0.057 before the fee, $0.052 after; $0.050 is needed.
        let totalMinor = 710;
        const budget = buildBudget({
          totalMinor,
          price: SONNET_PRICE,
          getBalance: async () => ({
            currencyCode: "RUB",
            subscriptionAmount: 0,
            topupAmount: totalMinor,
            total: totalMinor,
          }),
        });
        await budget.planStep({
          stepNumber: 0,
          steps: [],
          modelId: MODEL_ID,
          keepsTools: true,
        });
        const first = await budget.reserveSearch(SEARCH);
        totalMinor = 648;
        if (isSettled && first.isAllowed) {
          first.settle(true);
        }

        // Act
        const second = await budget.reserveSearch(SEARCH);

        // Assert
        expect(second.isAllowed).toBe(isAllowed);
      }
    );

    it("expects no results of a failed lookup", async () => {
      // Arrange: room for two lookups, the second needs the first's reading.
      const budget = buildBudget({ totalMinor: 800, price: SONNET_PRICE });
      await budget.planStep({
        stepNumber: 0,
        steps: [],
        modelId: MODEL_ID,
        keepsTools: true,
      });
      const first = await budget.reserveSearch(SEARCH);
      await budget.reserveSearch(SEARCH);
      if (first.isAllowed) {
        first.settle(false);
      }

      // Act: $0.0643 covers 5 + 12.5 (pending) + 17.5 + 20, not 72.5.
      const third = await budget.reserveSearch(SEARCH);

      // Assert
      expect(third.isAllowed).toBe(true);
    });

    it.each([
      // A $0.15 step expected to repeat leaves $0.02 of $0.32.
      [["0.15"], false],
      // A first step claims its ceiling too, but expects only $0.08.
      [[], true],
    ])(
      "beside a turn that ran %j, allows a second lookup: %s",
      async (costs, isAllowed) => {
        // Arrange
        const ledger = buildLedger();
        const buildTurn = (claimId: string) =>
          buildBudget({
            totalMinor: 4000,
            price: SONNET_PRICE,
            ledger,
            claimId,
          });
        await buildTurn("a").planStep({
          stepNumber: costs.length,
          steps: costs.map((cost) => step(cost)),
          modelId: MODEL_ID,
          keepsTools: true,
        });
        const second = buildTurn("b");
        await second.planStep({
          stepNumber: 0,
          steps: [],
          modelId: MODEL_ID,
          keepsTools: true,
        });
        await second.reserveSearch(SEARCH);

        // Act
        const lookup = await second.reserveSearch(SEARCH);

        // Assert
        expect(lookup.isAllowed).toBe(isAllowed);
      }
    );
  });

  describe("release", () => {
    const readOthers = (ledger: TurnSpendLedger) =>
      ledger.claim({
        userId: "user-1",
        turnId: "probe",
        spentMicroUsd: 0,
        expectedStepMicroUsd: 0,
        ceilingStepMicroUsd: 0,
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
      expect(await readOthers(ledger)).toEqual(NO_OTHER_CLAIMS);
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
      expect(await readOthers(inner)).toEqual(NO_OTHER_CLAIMS);
    });
  });
});
