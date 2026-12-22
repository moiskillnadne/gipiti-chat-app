import { beforeEach, describe, expect, it, vi } from "vitest";

import { API_USAGE_MARKUP, USAGE_MARKUP } from "@/lib/billing/constants";

type InsertedTransaction = {
  amount: number;
  markup: string;
  apiKeyId?: string;
  referenceType?: string;
  referenceId?: string;
  metadata?: unknown;
};

const { state, getCurrencyPricingMock } = vi.hoisted(() => ({
  state: { inserted: [] as InsertedTransaction[] },
  getCurrencyPricingMock: vi.fn(),
}));

const buildTx = () => ({
  select: () => ({
    from: () => ({
      where: () => ({
        for: () => ({
          limit: async () => [
            {
              userId: "user-1",
              currencyCode: "RUB",
              subscriptionAmount: 0,
              topupAmount: 1_000_000,
            },
          ],
        }),
      }),
    }),
  }),
  update: () => ({ set: () => ({ where: () => Promise.resolve() }) }),
  insert: () => ({
    values: (values: InsertedTransaction) => {
      state.inserted.push(values);
      return { returning: async () => [{ id: "txn-1" }] };
    },
  }),
});

vi.mock("@/server/db/connection", () => ({
  db: {
    transaction: async (
      run: (tx: ReturnType<typeof buildTx>) => Promise<unknown>
    ) => await run(buildTx()),
  },
}));
vi.mock("@/server/modules/billing/fx", () => ({
  getCurrencyPricing: getCurrencyPricingMock,
}));

import { chargeUsage } from "../balance";

describe("chargeUsage for API-key traffic", () => {
  beforeEach(() => {
    state.inserted = [];
    // 100 RUB per USD, kopecks.
    getCurrencyPricingMock.mockResolvedValue({ minorUnits: 2, fxRate: 100 });
  });

  it("prices at the API markup and records the key", async () => {
    // Arrange: $1 × 100 × 1.5 = 150 RUB = 15 000 kopecks.

    // Act
    const result = await chargeUsage({
      userId: "user-1",
      usdCost: 1,
      markup: API_USAGE_MARKUP,
      apiKeyId: "key-1",
    });

    // Assert
    expect(result?.amount).toBe(15_000);
    expect(state.inserted[0]).toMatchObject({
      amount: -15_000,
      markup: "1.5",
      apiKeyId: "key-1",
    });
  });

  it("charges exactly as before when neither option is given", async () => {
    // Act
    const result = await chargeUsage({ userId: "user-1", usdCost: 1 });

    // Assert: $1 × 100 × 1.5 = 15 000 kopecks, chat markup, no key column.
    expect(result?.amount).toBe(15_000);
    expect(state.inserted[0].markup).toBe(USAGE_MARKUP.toString());
    expect(state.inserted[0].markup).toBe("1.5");
    expect("apiKeyId" in state.inserted[0]).toBe(false);
  });

  it("records the reference only when one is given", async () => {
    // Act
    await chargeUsage({
      userId: "user-1",
      usdCost: 1,
      apiKeyId: "key-1",
      markup: API_USAGE_MARKUP,
      reference: { type: "gateway_generation", id: "gen_1" },
    });
    await chargeUsage({ userId: "user-1", usdCost: 1 });

    // Assert
    expect(state.inserted[0]).toMatchObject({
      referenceType: "gateway_generation",
      referenceId: "gen_1",
    });
    expect("referenceType" in state.inserted[1]).toBe(false);
    expect("referenceId" in state.inserted[1]).toBe(false);
  });
});

describe("chargeUsage token usage metadata", () => {
  beforeEach(() => {
    state.inserted = [];
    getCurrencyPricingMock.mockResolvedValue({ minorUnits: 2, fxRate: 100 });
  });

  it("writes the token fields when given and leaves the amount alone", async () => {
    // Arrange
    const tokenUsage = {
      inputTokens: 1000,
      cacheReadTokens: 700,
      cacheWriteTokens: 200,
      noCacheTokens: 100,
    };

    // Act
    const withTokens = await chargeUsage({
      userId: "user-1",
      usdCost: 1,
      tokenUsage,
    });
    const without = await chargeUsage({ userId: "user-1", usdCost: 1 });

    // Assert
    expect(state.inserted[0]).toMatchObject({ metadata: tokenUsage });
    expect(state.inserted[1].metadata).toBeUndefined();
    expect(withTokens?.amount).toBe(without?.amount);
  });
});
