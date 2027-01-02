import { beforeEach, describe, expect, it, vi } from "vitest";

import { loadPurchasePageData } from "@/app/(auth)/manage-subscription/_lib/load-purchase-page-data";
import { pickOfferedPlan } from "@/app/(auth)/manage-subscription/_lib/pick-offered-plan";

const api = vi.hoisted(() => ({ listPlans: vi.fn(), getMe: vi.fn() }));
const flags = vi.hoisted(() => ({ isSubscriptionAltPaymentsEnabled: vi.fn() }));

vi.mock("@/server/flags", () => flags);

vi.mock("@/server/api/_kit/server-caller", () => ({
  createServerCaller: () => ({
    plans: { list: api.listPlans },
    me: { get: api.getMe },
  }),
}));
vi.mock("@/server/modules/billing/currencies", () => ({
  getMinorUnits: vi.fn().mockResolvedValue(2),
}));
vi.mock("@/app/(auth)/manage-subscription/_lib/pick-offered-plan", () => ({
  pickOfferedPlan: vi.fn(),
}));

const offerOf = (amountMinor: number, currencyCode = "RUB") =>
  ({
    price: { amountMinor, currencyCode },
  }) as ReturnType<typeof pickOfferedPlan>;

const invited = { firstPaymentBonus: { percent: 15 } };

beforeEach(() => {
  vi.clearAllMocks();
  flags.isSubscriptionAltPaymentsEnabled.mockResolvedValue(false);
  api.listPlans.mockResolvedValue({ items: [] });
  api.getMe.mockResolvedValue(invited);
  vi.mocked(pickOfferedPlan).mockReturnValue(offerOf(99_900));
});

describe("the invite bonus of the purchase page", () => {
  it("is 150 rubles for the 999 ruble plan", async () => {
    expect((await loadPurchasePageData()).bonusMinor).toBe(15_000);
  });

  it("is nothing for an account that was not invited", async () => {
    api.getMe.mockResolvedValue({ firstPaymentBonus: null });

    expect((await loadPurchasePageData()).bonusMinor).toBe(0);
  });

  it.each([
    ["a plan not in rubles", offerOf(99_900, "USD")],
    ["a price below the minimum", offerOf(49_900)],
    ["no plan", null],
  ])("is nothing for %s", async (_case, offer) => {
    vi.mocked(pickOfferedPlan).mockReturnValue(offer);

    expect((await loadPurchasePageData()).bonusMinor).toBe(0);
  });

  it("is nothing when the account cannot be read, and the plan stays", async () => {
    const logged = vi.spyOn(console, "error").mockReturnValue(undefined);
    api.getMe.mockRejectedValue(new Error("down"));

    const data = await loadPurchasePageData();

    expect(data).toMatchObject({ bonusMinor: 0, offer: offerOf(99_900) });
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });
});

describe("the payment methods of the purchase page", () => {
  it.each([true, false])("follow the flag: %s", async (isEnabled) => {
    flags.isSubscriptionAltPaymentsEnabled.mockResolvedValue(isEnabled);

    const data = await loadPurchasePageData();

    expect(data.hasAlternativePaymentMethods).toBe(isEnabled);
  });

  it("are cards only when the flag cannot be read", async () => {
    const logged = vi.spyOn(console, "error").mockReturnValue(undefined);
    flags.isSubscriptionAltPaymentsEnabled.mockRejectedValue(new Error("down"));

    const data = await loadPurchasePageData();

    expect(data.hasAlternativePaymentMethods).toBe(false);
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });
});
