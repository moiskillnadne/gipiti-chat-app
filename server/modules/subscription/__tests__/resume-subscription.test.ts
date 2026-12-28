import { beforeEach, describe, expect, it, vi } from "vitest";

import { OutboundTimeoutError } from "@/server/http/fetch-with-deadline";
import {
  createSubscription,
  findSubscriptions,
  getSubscription,
} from "@/server/integrations/cloudpayments/cloudpayments";
import { resumeSubscription } from "@/server/modules/subscription/resume-subscription";

const updates = vi.hoisted((): Record<string, unknown>[] => []);

vi.mock("@/server/db/connection", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => [
            {
              code: "pro",
              billingPeriod: "monthly",
              billingPeriodCount: 1,
            },
          ],
        }),
      }),
    }),
    update: () => ({
      set: (values: Record<string, unknown>) => ({
        where: () => {
          updates.push(values);
          return Promise.resolve();
        },
      }),
    }),
  },
}));
vi.mock("@/server/integrations/cloudpayments/cloudpayments", () => ({
  createSubscription: vi.fn(),
  findSubscriptions: vi.fn(),
  getSubscription: vi.fn(),
}));
vi.mock("@/server/modules/billing/currencies", () => ({
  getMinorUnits: async () => 2,
}));
vi.mock("@/server/modules/users/queries/get-by-id", () => ({
  getUserById: async () => ({ email: "user@example.test" }),
}));
vi.mock("@/server/modules/billing/subscriptions", () => ({
  priceForCurrency: async () => 99_000,
  getActiveStatusSubscription: async () => ({
    id: "row-1",
    subscriptionId: "plan-1",
    externalSubscriptionId: "sc_old",
    cardToken: "token",
    currencyCode: "RUB",
    cancelAtPeriodEnd: true,
    currentPeriodEnd: new Date("2099-01-01T00:00:00Z"),
  }),
}));

const cancelledRecurrent = {
  Success: true,
  Message: null,
  Model: { Status: "Cancelled" },
} as never;

const found = (recurrents: unknown[]) =>
  ({ Success: true, Message: null, Model: recurrents }) as never;

const createdEarlier = {
  Id: "sc_lost",
  Status: "Active",
  StartDateIso: "2099-01-01T00:00:00",
  Amount: 990,
  Currency: "RUB",
};

describe("resumeSubscription after a provider that did not answer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    updates.length = 0;
    vi.spyOn(console, "error").mockImplementation(() => {
      // Logged on purpose.
    });
    vi.mocked(getSubscription).mockResolvedValue(cancelledRecurrent);
    vi.mocked(findSubscriptions).mockResolvedValue(found([]));
  });

  it("creates nothing while the old recurrent may still be active", async () => {
    vi.mocked(getSubscription).mockRejectedValue(
      new OutboundTimeoutError("CloudPayments", 1)
    );

    const result = await resumeSubscription("user-1");

    expect(result).toEqual({ outcome: "cp_failed" });
    expect(createSubscription).not.toHaveBeenCalled();
  });

  it("is not a success when the create gets no answer", async () => {
    vi.mocked(createSubscription).mockRejectedValue(
      new OutboundTimeoutError("CloudPayments", 1)
    );

    const result = await resumeSubscription("user-1");

    expect(result).toEqual({ outcome: "cp_failed" });
    expect(updates).toEqual([]);
  });

  it("sends the same idempotency id on a second try", async () => {
    vi.mocked(createSubscription).mockRejectedValue(
      new OutboundTimeoutError("CloudPayments", 1)
    );

    await resumeSubscription("user-1");
    await resumeSubscription("user-1");

    const [first, second] = vi.mocked(createSubscription).mock.calls;
    expect(first[0].requestId).toEqual(expect.any(String));
    expect(second[0].requestId).toBe(first[0].requestId);
  });

  it("takes the recurrent an earlier try did create", async () => {
    vi.mocked(findSubscriptions).mockResolvedValue(found([createdEarlier]));

    const result = await resumeSubscription("user-1");

    expect(result).toEqual({ outcome: "resumed" });
    expect(createSubscription).not.toHaveBeenCalled();
    expect(updates[0]).toMatchObject({
      externalSubscriptionId: "sc_lost",
      cancelAtPeriodEnd: false,
    });
  });
});
