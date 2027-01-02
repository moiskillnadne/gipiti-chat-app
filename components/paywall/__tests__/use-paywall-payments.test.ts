import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderHook } from "@/app/(auth)/_components/external/__tests__/hook-harness";
import { usePayment } from "@/app/(auth)/manage-subscription/hooks/use-payment";
import { useTopupFlow } from "@/app/account/_components/use-topup-flow";
import type { PaywallDto } from "@/client/shared/api/types";
import { usePaywallPayments } from "@/components/paywall/use-paywall-payments";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(
    await import("@/app/(auth)/manage-subscription/hooks/__tests__/react-hooks")
  ).reactHooks,
}));
vi.mock("@/app/(auth)/manage-subscription/hooks/use-payment", () => ({
  usePayment: vi.fn(() => ({ state: { phase: "idle" } })),
}));
vi.mock("@/app/account/_components/use-topup-flow", () => ({
  useTopupFlow: vi.fn(() => ({ stage: { name: "form" } })),
}));
vi.mock("@/app/account/_components/use-topup-recovery", () => ({
  useTopupRecovery: vi.fn(),
}));
vi.mock("@/hooks/use-stable-callback", () => ({
  useStableCallback: <Callback>(callback: Callback): Callback => callback,
}));
vi.mock("@/components/paywall/paywall-view", () => ({
  derivePaywallView: () => ({ name: "offer" }),
  isTopupReported: () => false,
}));

const renderPayments = (paywall: PaywallDto | undefined): void => {
  renderHook(() =>
    usePaywallPayments({
      userId: "user-1",
      paywall,
      priceMinor: 99_900,
      isOpen: false,
      onPaid: vi.fn(),
      onRecovered: () => true,
      onResultWaiting: vi.fn(),
    })
  );
};

const paywallWith = (
  isSubscriptionEnabled: boolean,
  isTopupEnabled: boolean
): PaywallDto =>
  ({
    hasAlternativePaymentMethods: isTopupEnabled,
    hasSubscriptionAlternativePaymentMethods: isSubscriptionEnabled,
    topup: null,
  }) as PaywallDto;

describe("the payment methods of the paywall window", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", { getItem: () => null });
    vi.stubGlobal("window", {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    [true, false],
    [false, true],
  ])(
    "keeps the two flags apart: subscription %s, top-up %s",
    (isSubscriptionEnabled, isTopupEnabled) => {
      renderPayments(paywallWith(isSubscriptionEnabled, isTopupEnabled));

      expect(usePayment).toHaveBeenLastCalledWith(
        expect.objectContaining({
          hasAlternativePaymentMethods: isSubscriptionEnabled,
        })
      );
      expect(useTopupFlow).toHaveBeenLastCalledWith(
        expect.objectContaining({
          hasAlternativePaymentMethods: isTopupEnabled,
        })
      );
    }
  );

  it("offers cards only before the account's facts arrive", () => {
    renderPayments(undefined);

    expect(usePayment).toHaveBeenLastCalledWith(
      expect.objectContaining({ hasAlternativePaymentMethods: false })
    );
  });
});
