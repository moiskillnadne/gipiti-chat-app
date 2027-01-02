import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  /** Rows returned by each `db.select()` chain, in call order. */
  selectResults: [] as unknown[][],
  updateSet: vi.fn(),
  /** Rows returned by `update().returning()`, in call order. */
  returningResults: [] as unknown[][],
  cancelSubscription: vi.fn(),
  getSubscription: vi.fn(),
  saveCancellationFeedback: vi.fn(),
  assignFreePlan: vi.fn(),
}));

vi.mock("server-only", () => ({}));
// The rows below are queued by call order; no account here has a discount.
vi.mock("@/server/modules/subscription/discount/find-discount", () => ({
  findDiscountOfUser: vi.fn(async () => null),
}));
vi.mock("@/server/modules/auth/next-auth", () => ({ auth: mocks.auth }));
vi.mock("@/server/db/connection", () => {
  const limit = () => Promise.resolve(mocks.selectResults.shift() ?? []);
  const select = () => ({
    from: () => ({
      where: () => ({ limit, orderBy: limit }),
    }),
  });
  const update = () => ({
    set: (values: Record<string, unknown>) => {
      mocks.updateSet(values);
      return {
        where: () =>
          Object.assign(Promise.resolve(), {
            returning: () =>
              Promise.resolve(mocks.returningResults.shift() ?? []),
          }),
      };
    },
  });

  const db = {
    select,
    update,
    execute: () => Promise.resolve(),
    transaction: <Result>(
      work: (executor: unknown) => Promise<Result>
    ): Promise<Result> => work(db),
  };

  return { db };
});
vi.mock("@/server/modules/subscription/subscription-init", () => ({
  assignFreePlan: mocks.assignFreePlan,
}));
vi.mock(
  "@/server/modules/subscription/queries/save-cancellation-feedback",
  () => ({
    saveCancellationFeedback: mocks.saveCancellationFeedback,
  })
);
vi.mock("@/server/integrations/cloudpayments/cloudpayments", () => ({
  cancelSubscription: mocks.cancelSubscription,
  getSubscription: mocks.getSubscription,
}));

import { DELETE } from "@/app/(chat)/api/subscription/route";

const USER_ID = "user-1";
const EXTERNAL_SUBSCRIPTION_ID = "sc_external_1";

const ACTIVE_SUBSCRIPTION = {
  id: "user-subscription-1",
  userId: USER_ID,
  subscriptionId: "catalog-1",
  status: "active",
  externalSubscriptionId: EXTERNAL_SUBSCRIPTION_ID,
  createdAt: new Date("2026-10-01T00:00:00Z"),
};

const CATALOG_ENTRY = { code: "pro", billingPeriod: "monthly" };

const DAY_MS = 86_400_000;

const cancelRequest = (body?: unknown): Request =>
  new Request("http://localhost/api/subscription", {
    method: "DELETE",
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const givenActiveSubscription = (
  overrides:
    | Partial<typeof ACTIVE_SUBSCRIPTION>
    | { externalSubscriptionId: null } = {}
): void => {
  mocks.selectResults.push(
    [{ ...ACTIVE_SUBSCRIPTION, ...overrides }],
    [CATALOG_ENTRY]
  );
};

const givenPastDueSubscription = (periodEndInDays: number): void => {
  const row = {
    ...ACTIVE_SUBSCRIPTION,
    status: "past_due",
    cancelledAt: null,
    currentPeriodEnd: new Date(Date.now() + periodEndInDays * DAY_MS),
  };
  mocks.selectResults.push([row], [CATALOG_ENTRY]);
  if (periodEndInDays < 0) {
    mocks.returningResults.push([{ ...row, status: "cancelled" }]);
  }
};

const givenProviderStatus = (status: string): void => {
  mocks.getSubscription.mockResolvedValue({
    Success: true,
    Model: { Status: status },
  });
};

describe("DELETE /api/subscription", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.selectResults.length = 0;
    mocks.returningResults.length = 0;
    mocks.auth.mockResolvedValue({ user: { id: USER_ID } });
    mocks.cancelSubscription.mockResolvedValue({ Success: true });
    mocks.getSubscription.mockResolvedValue({
      Success: true,
      Model: { Status: "Cancelled" },
    });
    vi.spyOn(console, "error").mockReturnValue(undefined);
    vi.spyOn(console, "log").mockReturnValue(undefined);
    vi.spyOn(console, "warn").mockReturnValue(undefined);
  });

  it("returns 401 without a session", async () => {
    // Arrange
    mocks.auth.mockResolvedValue(null);

    // Act
    const response = await DELETE(cancelRequest());

    // Assert
    expect(response.status).toBe(401);
    expect(mocks.cancelSubscription).not.toHaveBeenCalled();
    expect(mocks.updateSet).not.toHaveBeenCalled();
  });

  it("returns 404 and logs the user id when there is nothing to cancel", async () => {
    // Arrange
    mocks.selectResults.push([]);

    // Act
    const response = await DELETE(cancelRequest());

    // Assert
    expect(response.status).toBe(404);
    expect(mocks.updateSet).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledWith("[Subscription:Cancel] refused", {
      userId: USER_ID,
      reason: "not_found",
    });
  });

  it("returns 502 and cancels nothing locally when the provider call throws", async () => {
    // Arrange
    givenActiveSubscription();
    mocks.cancelSubscription.mockRejectedValue(
      new Error("CloudPayments API error: 503")
    );

    // Act
    const response = await DELETE(
      cancelRequest({ feedback: { reasons: ["too_expensive"] } })
    );

    // Assert
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "payment_provider_error" });
    expect(mocks.updateSet).not.toHaveBeenCalled();
    expect(mocks.saveCancellationFeedback).not.toHaveBeenCalled();
  });

  it("returns 502 and cancels nothing locally when the status check throws", async () => {
    // Arrange
    givenActiveSubscription();
    mocks.getSubscription.mockRejectedValue(new Error("network down"));

    // Act
    const response = await DELETE(cancelRequest());

    // Assert
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "payment_provider_error" });
    expect(mocks.updateSet).not.toHaveBeenCalled();
  });

  it("returns 502 and cancels nothing locally when the provider refuses", async () => {
    // Arrange
    givenActiveSubscription();
    mocks.cancelSubscription.mockResolvedValue({ Success: false });
    givenProviderStatus("Active");

    // Act
    const response = await DELETE(cancelRequest());

    // Assert
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error: "CloudPayments cancellation failed",
    });
    expect(mocks.updateSet).not.toHaveBeenCalled();
  });

  it("returns 502 when the provider does not confirm the cancellation", async () => {
    // Arrange
    givenActiveSubscription();
    mocks.getSubscription.mockResolvedValue({
      Success: true,
      Model: { Status: "Active" },
    });

    // Act
    const response = await DELETE(cancelRequest());

    // Assert
    expect(response.status).toBe(502);
    expect(mocks.updateSet).not.toHaveBeenCalled();
  });

  it("marks the subscription cancelled at period end once the provider confirms", async () => {
    // Arrange
    givenActiveSubscription();

    // Act
    const response = await DELETE(cancelRequest());

    // Assert
    expect(response.status).toBe(200);
    expect(mocks.cancelSubscription).toHaveBeenCalledWith(
      EXTERNAL_SUBSCRIPTION_ID
    );
    expect(mocks.updateSet).toHaveBeenCalledTimes(1);
    expect(mocks.updateSet).toHaveBeenCalledWith({
      cancelAtPeriodEnd: true,
      cancelledAt: expect.any(Date),
    });
  });

  it("cancels locally without calling the provider when there is no provider subscription", async () => {
    // Arrange
    givenActiveSubscription({ externalSubscriptionId: null });

    // Act
    const response = await DELETE(cancelRequest());

    // Assert
    expect(response.status).toBe(200);
    expect(mocks.cancelSubscription).not.toHaveBeenCalled();
    expect(mocks.updateSet).toHaveBeenCalledTimes(1);
  });

  it("saves the feedback of a successful cancellation", async () => {
    // Arrange
    givenActiveSubscription();

    // Act
    const response = await DELETE(
      cancelRequest({
        feedback: { reasons: [], additionalFeedback: "Слишком дорого" },
      })
    );

    // Assert
    expect(response.status).toBe(200);
    expect(mocks.saveCancellationFeedback).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: USER_ID,
        subscriptionId: ACTIVE_SUBSCRIPTION.id,
        additionalFeedback: "Слишком дорого",
        planName: CATALOG_ENTRY.code,
        billingPeriod: CATALOG_ENTRY.billingPeriod,
      })
    );
  });

  it.each(["Rejected", "Expired"])(
    "accepts a recurrent the provider reports as %s, even when the cancel call fails",
    async (status) => {
      // Arrange
      givenActiveSubscription();
      mocks.cancelSubscription.mockResolvedValue({ Success: false });
      givenProviderStatus(status);

      // Act
      const response = await DELETE(cancelRequest());

      // Assert
      expect(response.status).toBe(200);
      expect(mocks.updateSet).toHaveBeenCalledTimes(1);
    }
  );

  it("closes a past-due subscription whose paid period is over", async () => {
    // Arrange
    givenPastDueSubscription(-2);

    // Act
    const response = await DELETE(cancelRequest());

    // Assert
    expect(response.status).toBe(200);
    expect(mocks.updateSet).toHaveBeenCalledTimes(1);
    expect(mocks.updateSet).toHaveBeenCalledWith(
      expect.objectContaining({ status: "cancelled", cancelAtPeriodEnd: true })
    );
    expect(mocks.assignFreePlan).toHaveBeenCalledWith(
      USER_ID,
      expect.anything()
    );
  });

  it("schedules a past-due subscription whose paid period is still running", async () => {
    // Arrange
    givenPastDueSubscription(2);

    // Act
    const response = await DELETE(cancelRequest());

    // Assert
    expect(response.status).toBe(200);
    expect(mocks.updateSet).toHaveBeenCalledWith({
      status: "active",
      cancelAtPeriodEnd: true,
      cancelledAt: expect.any(Date),
      updatedAt: expect.any(Date),
    });
    expect(mocks.assignFreePlan).not.toHaveBeenCalled();
  });

  it("returns 502 and writes nothing when the recurrent stays PastDue", async () => {
    // Arrange
    givenPastDueSubscription(-2);
    givenProviderStatus("PastDue");

    // Act
    const response = await DELETE(cancelRequest());

    // Assert
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error: "CloudPayments did not confirm cancellation",
    });
    expect(mocks.updateSet).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith(
      "[Subscription:Cancel] refused",
      {
        userId: USER_ID,
        subscriptionId: ACTIVE_SUBSCRIPTION.id,
        status: "past_due",
        externalSubscriptionId: EXTERNAL_SUBSCRIPTION_ID,
        reason: "provider_not_confirmed",
        providerStatus: "PastDue",
      }
    );
  });

  it("returns 502 and writes nothing when the provider throws for a past-due row", async () => {
    // Arrange
    givenPastDueSubscription(-2);
    mocks.cancelSubscription.mockRejectedValue(new Error("network down"));

    // Act
    const response = await DELETE(cancelRequest());

    // Assert
    expect(response.status).toBe(502);
    expect(mocks.updateSet).not.toHaveBeenCalled();
    expect(mocks.assignFreePlan).not.toHaveBeenCalled();
  });

  it("answers 500 when assigning the free plan fails, so the cancel can be repeated", async () => {
    // Arrange
    givenPastDueSubscription(-2);
    const failure = new Error("balance locked");
    mocks.assignFreePlan.mockRejectedValueOnce(failure);

    // Act
    const response = await DELETE(cancelRequest());

    // Assert: the closing update and the downgrade are one transaction.
    expect(response.status).toBe(500);
    expect(console.error).toHaveBeenCalledWith(
      "[Subscription:Cancel] refused",
      expect.objectContaining({ userId: USER_ID, error: failure })
    );
  });

  it("stops every recurrent before closing the leftover past-due row", async () => {
    // Arrange
    mocks.selectResults.push(
      [
        {
          ...ACTIVE_SUBSCRIPTION,
          id: "user-subscription-old",
          status: "past_due",
          externalSubscriptionId: "sc_old",
        },
        ACTIVE_SUBSCRIPTION,
      ],
      [CATALOG_ENTRY]
    );

    // Act
    const response = await DELETE(cancelRequest());

    // Assert
    expect(response.status).toBe(200);
    expect(mocks.cancelSubscription.mock.calls).toEqual([
      [EXTERNAL_SUBSCRIPTION_ID],
      ["sc_old"],
    ]);
    expect(mocks.updateSet.mock.calls).toEqual([
      [expect.objectContaining({ status: "cancelled" })],
      [{ cancelAtPeriodEnd: true, cancelledAt: expect.any(Date) }],
    ]);
    expect(console.log).toHaveBeenCalledWith(
      "[Subscription:Cancel] cancelled",
      expect.objectContaining({
        providerStatuses: ["Cancelled", "Cancelled"],
      })
    );
  });

  it.each([
    { periodEndInDays: -2, outcome: "closed" },
    { periodEndInDays: 2, outcome: "scheduled" },
  ])(
    "answers with the outcome $outcome",
    async ({ periodEndInDays, outcome }) => {
      // Arrange
      givenPastDueSubscription(periodEndInDays);

      // Act
      const response = await DELETE(cancelRequest());

      // Assert
      expect(await response.json()).toMatchObject({ success: true, outcome });
    }
  );

  it("accepts feedback without a reasons array", async () => {
    // Arrange
    givenActiveSubscription();

    // Act
    const response = await DELETE(
      cancelRequest({ feedback: { additionalFeedback: "Дорого" } })
    );

    // Assert
    expect(response.status).toBe(200);
    expect(mocks.saveCancellationFeedback).toHaveBeenCalledWith(
      expect.objectContaining({ reasons: [], additionalFeedback: "Дорого" })
    );
  });
});
