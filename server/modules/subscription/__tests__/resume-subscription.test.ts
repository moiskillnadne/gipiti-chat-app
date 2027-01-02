import { beforeEach, describe, expect, it, vi } from "vitest";

import { OutboundTimeoutError } from "@/server/http/fetch-with-deadline";
import {
  createSubscription,
  findSubscriptions,
  getSubscription,
} from "@/server/integrations/cloudpayments/cloudpayments";
import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";
import { findDiscountOfUser } from "@/server/modules/subscription/discount/find-discount";
import { resumeSubscription } from "@/server/modules/subscription/resume-subscription";

const updates = vi.hoisted((): Record<string, unknown>[] => []);

vi.mock("@/server/modules/subscription/discount/find-discount", () => ({
  findDiscountOfUser: vi.fn(async () => null),
}));
vi.mock("@/server/modules/alerts/send-ops-alert", () => ({
  scheduleOpsAlert: vi.fn(),
}));
vi.mock("@/server/modules/subscription/discount/under-user-lock", () => ({
  underUserLock: (
    _userId: string,
    work: (executor: unknown) => unknown
  ): unknown => work({}),
}));
vi.mock("@/server/modules/subscription/discount/write-discount", () => ({
  activatePendingDiscount: vi.fn(),
  bumpAttempt: vi.fn(async (discount: unknown) => discount),
  setDiscountStatus: vi.fn(),
}));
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
  SuccessfulTransactionsNumber: 0,
};

const timedOut = () => new OutboundTimeoutError("CloudPayments", 1);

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

  it.each([
    ["a network error", () => Promise.reject(new TypeError("fetch failed"))],
    ["a 5xx", () => Promise.reject(new Error("CloudPayments API error: 502"))],
    ["a refusal", () => Promise.resolve({ Success: false } as never)],
  ])("creates nothing when the status read ends in %s", async (_name, read) => {
    vi.mocked(getSubscription).mockImplementation(read);

    const result = await resumeSubscription("user-1");

    expect(result).toEqual({ outcome: "cp_failed" });
    expect(createSubscription).not.toHaveBeenCalled();
  });

  it("keeps the old recurrent when the list shows it active", async () => {
    vi.mocked(getSubscription).mockRejectedValue(timedOut());
    vi.mocked(findSubscriptions).mockResolvedValue(
      found([{ Id: "sc_old", Status: "Active" }])
    );

    const result = await resumeSubscription("user-1");

    expect(result).toEqual({ outcome: "flags_cleared" });
    expect(createSubscription).not.toHaveBeenCalled();
  });

  it.each([
    ["is refused", () => Promise.resolve({ Success: false } as never)],
    ["is no list", () => Promise.resolve({ Success: true } as never)],
    ["gets no answer", () => Promise.reject(timedOut())],
  ])("creates nothing when the list %s", async (_name, list) => {
    vi.mocked(findSubscriptions).mockImplementation(list);

    const result = await resumeSubscription("user-1");

    expect(result).toEqual({ outcome: "cp_failed" });
    expect(createSubscription).not.toHaveBeenCalled();
  });

  it.each([
    ["a shifted second", "2099-01-01T00:00:01"],
    ["another time zone", "2099-01-01T03:00:00"],
    ["a zone suffix", "2099-01-01T03:00:00+03:00"],
  ])("recognises its recurrent despite %s", async (_name, StartDateIso) => {
    vi.mocked(findSubscriptions).mockResolvedValue(
      found([{ ...createdEarlier, StartDateIso }])
    );

    await resumeSubscription("user-1");

    expect(createSubscription).not.toHaveBeenCalled();
  });

  it.each([
    ["has charged before", { SuccessfulTransactionsNumber: 1 }],
    ["starts another week", { StartDateIso: "2099-01-08T00:00:00" }],
    ["has another price", { Amount: 1 }],
  ])("does not take a recurrent that %s", async (_name, difference) => {
    vi.mocked(findSubscriptions).mockResolvedValue(
      found([{ ...createdEarlier, ...difference }])
    );
    vi.mocked(createSubscription).mockResolvedValue({
      Success: true,
      Model: { Id: "sc_new" },
    } as never);

    await resumeSubscription("user-1");

    expect(updates[0]).toMatchObject({ externalSubscriptionId: "sc_new" });
  });

  it("finds the recurrent of a create that got no answer", async () => {
    vi.mocked(createSubscription).mockRejectedValue(timedOut());
    vi.mocked(findSubscriptions)
      .mockResolvedValueOnce(found([]))
      .mockResolvedValueOnce(found([createdEarlier]));

    const result = await resumeSubscription("user-1");

    expect(result).toEqual({ outcome: "resumed" });
    expect(updates[0]).toMatchObject({ externalSubscriptionId: "sc_lost" });
  });

  it("logs one fixed line when the recurrent stays unknown", async () => {
    vi.mocked(createSubscription).mockRejectedValue(timedOut());

    await resumeSubscription("user-1");

    expect(console.error).toHaveBeenCalledExactlyOnceWith(
      "resume: recurrent state unknown",
      expect.objectContaining({
        userId: "user-1",
        rowId: "row-1",
        startDate: "2099-01-01T00:00:00",
      })
    );
    expect(scheduleOpsAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        key: "resume-recurrent-unknown",
        dedupeId: "row-1",
      })
    );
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

describe("resumeSubscription with discounted charges left", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSubscription).mockResolvedValue(cancelledRecurrent);
    vi.mocked(findSubscriptions).mockResolvedValue(found([]));
    vi.mocked(createSubscription).mockResolvedValue({
      Success: true,
      Message: null,
      Model: { Id: "sc_new" },
    } as never);
  });

  it("creates the recurrent at the discounted price", async () => {
    vi.mocked(findDiscountOfUser).mockResolvedValueOnce({
      id: "discount-1",
      userId: "user-1",
      userSubscriptionId: "row-1",
      discountedPriceMinor: 69_300,
      totalCharges: 3,
      usedCharges: 1,
      status: "active",
    } as never);

    await resumeSubscription("user-1");

    expect(createSubscription).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 693 })
    );
  });
});
