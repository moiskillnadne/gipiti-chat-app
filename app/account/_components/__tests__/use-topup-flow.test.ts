import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@/app/(auth)/_components/external/__tests__/hook-harness";
import { runEffectsAgain } from "@/app/(auth)/manage-subscription/hooks/__tests__/react-hooks";
import { track } from "@/client/shared/analytics/analytics";
import { WIDGET_CANCELLED_REASON } from "@/client/shared/analytics/track-payment";
import {
  fetchPaymentIntentStatus,
  startPaymentIntent,
} from "@/client/shared/api/payment-intent";
import type {
  PaymentIntentDto,
  PaymentIntentStatusDto,
} from "@/client/shared/api/types";
import { openPaymentWidget } from "@/lib/payments/open-payment-widget";
import { useTopupFlow } from "../use-topup-flow";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(
    await import("@/app/(auth)/manage-subscription/hooks/__tests__/react-hooks")
  ).reactHooks,
}));
vi.mock("@/client/shared/analytics/analytics", () => ({ track: vi.fn() }));
vi.mock("@/client/shared/api/payment-intent", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/client/shared/api/payment-intent")
  >()),
  startPaymentIntent: vi.fn(),
  fetchPaymentIntentStatus: vi.fn(),
}));
vi.mock("@/lib/payments/cloudpayments-widget", () => ({
  loadCloudPaymentsScript: vi.fn(),
}));
vi.mock("@/lib/payments/open-payment-widget", () => ({
  openPaymentWidget: vi.fn(),
}));
vi.mock("@/lib/client-logger", () => ({
  clientLog: { error: vi.fn(), info: vi.fn() },
}));

const INTENT_ID = "7f0c1b9e-3d1a-4c55-9a52-0d6f3b1c2e44";
const STORED_KEY = "topup_intent_id";
const QUIET_KEY = "topup_intent_quiet";

type Callbacks = Parameters<typeof openPaymentWidget>[0]["callbacks"] & object;

const entries = new Map<string, string>();
const onBalanceChanged = vi.fn();

const renderFlow = (options: { isCancelDeclined?: boolean } = {}) =>
  renderHook(() =>
    useTopupFlow({
      source: "paywall",
      isOpen: true,
      minAmountMajor: 100,
      minorUnits: 2,
      defaultAmountMajor: 500,
      hasAlternativePaymentMethods: false,
      hasFirstPaymentBonus: false,
      onBalanceChanged,
      ...options,
    })
  );

const answer = (status: string): PaymentIntentStatusDto =>
  ({
    id: INTENT_ID,
    status,
    amount: { amountMinor: 50_000, currencyCode: "RUB" },
    balance: { total: { amountMinor: 75_000, currencyCode: "RUB" } },
  }) as unknown as PaymentIntentStatusDto;

const widgetCallbacks = (): Callbacks =>
  vi.mocked(openPaymentWidget).mock.calls.at(-1)?.[0].callbacks as Callbacks;

const reportSuccess = (): void => {
  (widgetCallbacks().onSuccess as () => void)();
};

/** The user closes the widget: CloudPayments may call both of these. */
const cancelWidget = (): void => {
  const callbacks = widgetCallbacks();
  (callbacks.onFail as (reason: string) => void)(WIDGET_CANCELLED_REASON);
  (callbacks.onComplete as (result: { success: boolean }) => void)({
    success: false,
  });
};

describe("useTopupFlow", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    entries.clear();
    const storage = {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => entries.set(key, value),
      removeItem: (key: string) => entries.delete(key),
    };
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("window", {
      localStorage: storage,
      sessionStorage: storage,
    });
    vi.mocked(startPaymentIntent).mockResolvedValue({
      id: INTENT_ID,
      expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
      cloudpayments: {},
    } as unknown as PaymentIntentDto);
    vi.mocked(fetchPaymentIntentStatus).mockResolvedValue(answer("pending"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetAllMocks();
  });

  it("starts with the caller's amount and makes one intent with one key", async () => {
    const { result } = renderFlow();

    await Promise.all([result.current.submit(), result.current.submit()]);

    expect(startPaymentIntent).toHaveBeenCalledExactlyOnceWith(
      { kind: "topup", amountMinor: 50_000 },
      expect.any(String)
    );
    expect(openPaymentWidget).toHaveBeenCalledTimes(1);
    expect(result.current.stage.name).toBe("processing");
    expect(entries.get(STORED_KEY)).toBe(INTENT_ID);
  });

  it("opens no widget for an abandoned submit", async () => {
    const { result } = renderFlow();

    const submitting = result.current.submit();
    result.current.reset();
    await submitting;

    expect(openPaymentWidget).not.toHaveBeenCalled();
    expect(result.current.stage.name).toBe("amount");
  });

  it("lets the caller close when the widget has reported nothing", async () => {
    const { result } = renderFlow();
    await result.current.submit();

    expect(result.current.stopWaiting()).toBe("abandoned");
    expect(result.current.stage.name).toBe("processing");
  });

  it("is unconfirmed after a stopped wait, and a close keeps the stored payment", async () => {
    const { result } = renderFlow();
    await result.current.submit();
    reportSuccess();

    expect(result.current.stopWaiting()).toBe("unconfirmed");
    await vi.advanceTimersByTimeAsync(0);
    expect(result.current.stage.name).toBe("unconfirmed");

    result.current.reset();

    expect(entries.get(STORED_KEY)).toBe(INTENT_ID);
  });

  it("reports a credited payment to the caller and forgets it", async () => {
    const { result } = renderFlow();
    await result.current.submit();
    onBalanceChanged.mockClear();
    vi.mocked(fetchPaymentIntentStatus).mockResolvedValue(answer("succeeded"));

    reportSuccess();
    await vi.advanceTimersByTimeAsync(0);

    expect(result.current.stage).toMatchObject({
      name: "success",
      balanceTotalMinor: 75_000,
    });
    expect(onBalanceChanged).toHaveBeenCalledTimes(1);
    expect(entries.get(STORED_KEY)).toBeUndefined();
    const props = vi
      .mocked(track)
      .mock.calls.map((call) => call[1] as unknown as Record<string, unknown>);
    expect(props).toHaveLength(3);
    for (const eventProps of props) {
      expect(eventProps.source).toBe("paywall");
    }
  });

  it("calls a cancelled widget a decline by default", async () => {
    const { result } = renderFlow();
    await result.current.submit();

    cancelWidget();

    expect(result.current.stage.name).toBe("declined");
  });

  it("goes back to the amount on a cancel when it is not a decline, then follows a success", async () => {
    const { result } = renderFlow({ isCancelDeclined: false });
    await result.current.submit();
    vi.mocked(track).mockClear();

    cancelWidget();

    expect(result.current.stage).toMatchObject({
      name: "amount",
      isSubmitting: false,
    });
    expect(vi.mocked(track).mock.calls.map((call) => call[0])).toEqual([
      "checkout_abandoned",
    ]);

    reportSuccess();
    expect(result.current.stage.name).toBe("processing");
  });

  it("opens the widget for a screen whose effects ran again meanwhile", async () => {
    const { result } = renderFlow();

    const submitting = result.current.submit();
    runEffectsAgain();
    await submitting;

    expect(openPaymentWidget).toHaveBeenCalledTimes(1);
    expect(result.current.stage.name).toBe("processing");
  });

  it("opens no widget once the screen is gone", async () => {
    const { result, unmount } = renderFlow();

    const submitting = result.current.submit();
    unmount();
    await submitting;

    expect(openPaymentWidget).not.toHaveBeenCalled();
  });

  it.each(["Insufficient funds", WIDGET_CANCELLED_REASON])(
    "keeps waiting when onFail says %s after the success",
    async (reason) => {
      const { result } = renderFlow();
      await result.current.submit();

      reportSuccess();
      (widgetCallbacks().onFail as (value: string) => void)(reason);

      expect(result.current.stage.name).toBe("processing");
    }
  );

  it.each<[string, () => void]>([
    ["onSuccess", reportSuccess],
    [
      "onFail with a decline",
      () =>
        (widgetCallbacks().onFail as (value: string) => void)(
          "Insufficient funds"
        ),
    ],
    [
      "onFail with a cancel",
      () =>
        (widgetCallbacks().onFail as (value: string) => void)(
          WIDGET_CANCELLED_REASON
        ),
    ],
    [
      "onComplete",
      () =>
        (widgetCallbacks().onComplete as (value: object) => void)({
          success: false,
        }),
    ],
  ])("mutes the reminder on %s, also for an abandoned flow", async (_, say) => {
    const { result } = renderFlow();
    await result.current.submit();
    expect(entries.get(QUIET_KEY)).toBeUndefined();

    result.current.reset();
    say();

    expect(entries.get(QUIET_KEY)).toBe(INTENT_ID);
  });
});
