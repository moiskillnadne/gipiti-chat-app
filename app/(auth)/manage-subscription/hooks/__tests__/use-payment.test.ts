import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@/app/(auth)/_components/external/__tests__/hook-harness";
import { track } from "@/client/shared/analytics/analytics";
import {
  fetchPaymentIntentStatus,
  startPaymentIntent,
} from "@/client/shared/api/payment-intent";
import type {
  PaymentIntentDto,
  PaymentIntentStatusDto,
} from "@/client/shared/api/types";
import { toast } from "@/components/toast";
import { openPaymentWidget } from "@/lib/payments/open-payment-widget";
import { type UsePaymentOptions, usePayment } from "../use-payment";

const { replace, update } = vi.hoisted(() => ({
  replace: vi.fn(),
  update: vi.fn(),
}));

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(await import("./react-hooks")).reactHooks,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));
vi.mock("next-auth/react", () => ({
  useSession: () => ({
    update,
    status: "authenticated",
    data: { user: { id: "user-1" } },
  }),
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
vi.mock("@/components/toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/client-logger", () => ({
  clientLog: { error: vi.fn(), info: vi.fn() },
}));

const INTENT_ID = "7f0c1b9e-3d1a-4c55-9a52-0d6f3b1c2e44";
const STORED_KEY = "payment_intent_id";

type Callbacks = Parameters<typeof openPaymentWidget>[0]["callbacks"] & object;

const entries = new Map<string, string>();

const stubBrowser = (): void => {
  const storage = {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  };
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("window", {
    location: { search: "", origin: "https://example.test" },
    localStorage: storage,
    sessionStorage: storage,
  });
  vi.stubGlobal("document", {
    visibilityState: "visible",
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
};

const intent = (): PaymentIntentDto =>
  ({
    id: INTENT_ID,
    expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    cloudpayments: {},
  }) as unknown as PaymentIntentDto;

const answer = (status: string): PaymentIntentStatusDto =>
  ({
    id: INTENT_ID,
    status,
    failureCode: null,
    amount: { amountMinor: 99_900, currencyCode: "RUB" },
  }) as unknown as PaymentIntentStatusDto;

const widgetCallbacks = (): Callbacks =>
  vi.mocked(openPaymentWidget).mock.calls.at(-1)?.[0].callbacks as Callbacks;

const report = (callbacks: Callbacks, name: "success" | "fail"): void => {
  if (name === "success") {
    (callbacks.onSuccess as () => void)();
    return;
  }
  (callbacks.onFail as (reason: string) => void)("Insufficient funds");
};

const redirecting: UsePaymentOptions = {
  source: "purchase_page",
  successRedirectUrl: "/account",
};

const renderSubscribed = async (options: UsePaymentOptions = redirecting) => {
  const hook = renderHook(() => usePayment(options));
  await hook.result.current.subscribe("basic_monthly");

  return hook;
};

const followToTimeout = async (): Promise<void> => {
  report(widgetCallbacks(), "success");
  await vi.advanceTimersByTimeAsync(31_000);
};

const trackedProps = (): Record<string, unknown>[] =>
  vi
    .mocked(track)
    .mock.calls.map((call) => call[1] as unknown as Record<string, unknown>);

const trackedNames = (): string[] =>
  vi.mocked(track).mock.calls.map((call) => call[0]);

describe("usePayment", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    entries.clear();
    stubBrowser();
    vi.mocked(startPaymentIntent).mockImplementation(() =>
      Promise.resolve(intent())
    );
    vi.mocked(fetchPaymentIntentStatus).mockResolvedValue(answer("pending"));
    update.mockResolvedValue(null);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    vi.mocked(startPaymentIntent).mockReset();
    vi.mocked(fetchPaymentIntentStatus).mockReset();
  });

  it("makes one intent for two calls in a row", async () => {
    const { result } = renderHook(() => usePayment(redirecting));

    await Promise.all([
      result.current.subscribe("basic_monthly"),
      result.current.subscribe("basic_monthly"),
    ]);

    expect(startPaymentIntent).toHaveBeenCalledTimes(1);
    expect(openPaymentWidget).toHaveBeenCalledTimes(1);
    expect(result.current.state.phase).toBe("waiting");
  });

  it("opens no widget for a submit the caller abandoned", async () => {
    const { result } = renderHook(() => usePayment(redirecting));

    const submitting = result.current.subscribe("basic_monthly");
    result.current.reset();
    await submitting;

    expect(openPaymentWidget).not.toHaveBeenCalled();
    expect(result.current.state.phase).toBe("idle");
  });

  it("redirects after a success and refreshes the session first", async () => {
    await renderSubscribed();
    vi.mocked(fetchPaymentIntentStatus).mockResolvedValue(answer("succeeded"));

    report(widgetCallbacks(), "success");
    await vi.advanceTimersByTimeAsync(2000);

    expect(update).toHaveBeenCalledWith({});
    expect(replace).toHaveBeenCalledExactlyOnceWith("/account");
    expect(entries.get(STORED_KEY)).toBeUndefined();
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it("calls back without navigating or toasting, even when the session refresh fails", async () => {
    const onSucceeded = vi.fn();
    update.mockRejectedValue(new Error("offline"));
    const { result } = await renderSubscribed({
      source: "paywall",
      hasToasts: false,
      onSucceeded,
    });
    vi.mocked(fetchPaymentIntentStatus).mockResolvedValue(answer("succeeded"));

    report(widgetCallbacks(), "success");
    await vi.advanceTimersByTimeAsync(2000);

    expect(onSucceeded).toHaveBeenCalledExactlyOnceWith(answer("succeeded"));
    expect(result.current.state.phase).toBe("succeeded");
    expect(replace).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });

  it("is unconfirmed after 30 s and a close keeps the stored payment", async () => {
    const { result } = await renderSubscribed();

    await followToTimeout();

    expect(result.current.state.phase).toBe("unconfirmed");

    result.current.reset();

    expect(result.current.state.phase).toBe("idle");
    expect(entries.get(STORED_KEY)).toBe(INTENT_ID);
  });

  it("is unconfirmed, not failed, when a reported payment reads expired", async () => {
    const { result } = await renderSubscribed();
    vi.mocked(fetchPaymentIntentStatus).mockResolvedValue(answer("expired"));

    report(widgetCallbacks(), "success");
    await vi.advanceTimersByTimeAsync(10);

    expect(result.current.state.phase).toBe("unconfirmed");
    expect(entries.get(STORED_KEY)).toBe(INTENT_ID);
    expect(trackedNames()).not.toContain("payment_failed");
    expect(toast).not.toHaveBeenCalled();
  });

  it.each(["pending", "failed", "expired"])(
    "stays unconfirmed when the recheck reads %s",
    async (status) => {
      const { result } = await renderSubscribed();
      await followToTimeout();
      vi.mocked(fetchPaymentIntentStatus).mockClear();
      vi.mocked(fetchPaymentIntentStatus).mockResolvedValue(answer(status));

      await Promise.all([result.current.recheck(), result.current.recheck()]);

      expect(fetchPaymentIntentStatus).toHaveBeenCalledTimes(1);
      expect(result.current.state).toMatchObject({
        phase: "unconfirmed",
        isChecking: false,
        hasRechecked: true,
      });
    }
  );

  it("stays unconfirmed when the recheck cannot reach the server", async () => {
    const { result } = await renderSubscribed();
    await followToTimeout();
    vi.mocked(fetchPaymentIntentStatus).mockRejectedValue(new Error("network"));

    await result.current.recheck();

    expect(result.current.state).toMatchObject({
      phase: "unconfirmed",
      hasRechecked: true,
    });
  });

  it("takes the normal success path when the recheck reads succeeded", async () => {
    const { result } = await renderSubscribed();
    await followToTimeout();
    vi.mocked(fetchPaymentIntentStatus).mockResolvedValue(answer("succeeded"));

    const checking = result.current.recheck();
    await vi.advanceTimersByTimeAsync(2000);
    await checking;

    expect(result.current.state.phase).toBe("succeeded");
    expect(replace).toHaveBeenCalledExactlyOnceWith("/account");
    expect(entries.get(STORED_KEY)).toBeUndefined();
  });

  it("drops a recheck answered after the screen was closed", async () => {
    const { result } = await renderSubscribed();
    await followToTimeout();
    vi.mocked(fetchPaymentIntentStatus).mockResolvedValue(answer("succeeded"));

    const checking = result.current.recheck();
    result.current.reset();
    await checking;

    expect(result.current.state.phase).toBe("idle");
    expect(replace).not.toHaveBeenCalled();
  });

  it("stops the wait only after the widget reported a payment", async () => {
    const { result } = await renderSubscribed();

    expect(result.current.stopWaiting()).toBe(false);

    report(widgetCallbacks(), "success");

    expect(result.current.stopWaiting()).toBe(true);
    await vi.advanceTimersByTimeAsync(31_000);
    expect(result.current.state.phase).toBe("unconfirmed");
    expect(entries.get(STORED_KEY)).toBe(INTENT_ID);
  });

  it("carries the source on every event", async () => {
    await renderSubscribed();
    report(widgetCallbacks(), "fail");
    await followToTimeout();

    expect(trackedNames()).toEqual([
      "checkout_started",
      "checkout_widget_opened",
      "payment_failed",
      "payment_unconfirmed",
    ]);
    for (const props of trackedProps()) {
      expect(props.source).toBe("purchase_page");
    }
  });
});
