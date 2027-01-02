import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@/app/(auth)/_components/external/__tests__/hook-harness";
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
import { toast } from "@/components/toast";
import { openPaymentWidget } from "@/lib/payments/open-payment-widget";
import { type UsePaymentOptions, usePayment } from "../use-payment";
import { runEffectsAgain } from "./react-hooks";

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
const OTHER_INTENT_ID = "2a9d4e51-6b0f-4d8a-8f53-1c7e9b3a5d20";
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

const inMinutes = (minutes: number): string =>
  new Date(Date.now() + minutes * 60 * 1000).toISOString();

const intent = (expiresAt = inMinutes(30)): PaymentIntentDto =>
  ({
    id: INTENT_ID,
    expiresAt,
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

/** The user closes the widget: CloudPayments may call both of these. */
const cancelWidget = (callbacks: Callbacks): void => {
  (callbacks.onFail as (reason: string) => void)(WIDGET_CANCELLED_REASON);
};

const completeWidget = (callbacks: Callbacks): void => {
  (callbacks.onComplete as (result: { success: boolean }) => void)({
    success: false,
  });
};

/** What a tab that opened the widget of `intentId` left behind. */
const storeOpened = (intentId: string): void => {
  entries.set(STORED_KEY, intentId);
  entries.set("payment_intent_expires_at", inMinutes(30));
  entries.set("payment_widget_opened", new Date().toISOString());
};

const returnToTab = async (): Promise<void> => {
  const calls = vi.mocked(document.addEventListener).mock.calls;
  (calls.at(-1)?.[1] as () => void)();
  await vi.advanceTimersByTimeAsync(0);
};

/** A status read that is answered only when the spec says so. */
const holdRead = () => {
  const held = {} as {
    answer: (status: PaymentIntentStatusDto) => void;
    fail: (error: Error) => void;
  };
  vi.mocked(fetchPaymentIntentStatus).mockImplementationOnce(
    () =>
      new Promise((resolve, reject) => {
        held.answer = resolve;
        held.fail = reject;
      })
  );

  return held;
};

const readIds = (): string[] =>
  vi.mocked(fetchPaymentIntentStatus).mock.calls.map((call) => call[0]);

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

  it.each([
    [undefined, false],
    [false, false],
    [true, true],
  ])(
    "tells the widget about other payment methods: %s",
    async (hasAlternativePaymentMethods, expected) => {
      await renderSubscribed({ ...redirecting, hasAlternativePaymentMethods });

      expect(openPaymentWidget).toHaveBeenCalledWith(
        expect.objectContaining({ hasSubscriptionAlternativeMethods: expected })
      );
    }
  );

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

  it("follows a stored payment on mount", async () => {
    storeOpened(INTENT_ID);
    vi.mocked(fetchPaymentIntentStatus).mockResolvedValue(answer("succeeded"));

    renderHook(() => usePayment(redirecting));
    await vi.advanceTimersByTimeAsync(2000);

    expect(replace).toHaveBeenCalledExactlyOnceWith("/account");
    expect(entries.get(STORED_KEY)).toBeUndefined();
  });

  it("follows a stored payment when the tab returns", async () => {
    storeOpened(INTENT_ID);
    const { result } = renderHook(() => usePayment(redirecting));
    await vi.advanceTimersByTimeAsync(0);
    expect(result.current.state.phase).toBe("idle");
    vi.mocked(fetchPaymentIntentStatus).mockResolvedValue(answer("succeeded"));

    await returnToTab();
    await vi.advanceTimersByTimeAsync(2000);

    expect(result.current.state.phase).toBe("succeeded");
  });

  it.each(["answered", "failed"])(
    "shows nothing of an old payment whose read %s after a new checkout",
    async (ending) => {
      storeOpened(OTHER_INTENT_ID);
      const held = holdRead();
      const { result } = await renderSubscribed();

      if (ending === "answered") {
        held.answer(answer("failed"));
      } else {
        held.fail(new Error("network"));
      }
      await vi.advanceTimersByTimeAsync(0);

      expect(result.current.state.phase).toBe("waiting");
      expect(toast).not.toHaveBeenCalled();
      expect(readIds()).toEqual([OTHER_INTENT_ID]);
    }
  );

  it("drops a follow of an old payment at a new checkout", async () => {
    storeOpened(OTHER_INTENT_ID);
    vi.mocked(fetchPaymentIntentStatus).mockResolvedValue(answer("processing"));
    const { result } = renderHook(() => usePayment(redirecting));
    await vi.advanceTimersByTimeAsync(0);
    vi.mocked(fetchPaymentIntentStatus).mockResolvedValue(answer("pending"));

    await result.current.subscribe("basic_monthly");
    await followToTimeout();
    vi.mocked(fetchPaymentIntentStatus).mockClear();
    await result.current.recheck();

    expect(result.current.state.phase).toBe("unconfirmed");
    expect(readIds()).toEqual([INTENT_ID]);
  });

  it("follows the paid payment although another one is being followed", async () => {
    const { result } = await renderSubscribed();
    // Another tab stored its own payment; its status cannot be read.
    storeOpened(OTHER_INTENT_ID);
    vi.mocked(fetchPaymentIntentStatus).mockRejectedValue(new Error("network"));
    await returnToTab();
    vi.mocked(fetchPaymentIntentStatus).mockClear();
    vi.mocked(fetchPaymentIntentStatus).mockResolvedValue(answer("succeeded"));

    report(widgetCallbacks(), "success");
    await vi.advanceTimersByTimeAsync(2000);

    expect(readIds()).toEqual([INTENT_ID]);
    expect(result.current.state.phase).toBe("succeeded");
  });

  it("shows nothing when a payment nobody reported stays pending", async () => {
    const { result } = await renderSubscribed();
    vi.mocked(fetchPaymentIntentStatus).mockRejectedValueOnce(
      new Error("network")
    );

    // Back from an SMS with the widget still open.
    await returnToTab();
    await vi.advanceTimersByTimeAsync(31_000);

    expect(result.current.state.phase).toBe("idle");
    expect(trackedNames()).not.toContain("payment_unconfirmed");
    expect(entries.get(STORED_KEY)).toBe(INTENT_ID);
  });

  it("is unconfirmed when a followed payment could never be read", async () => {
    storeOpened(INTENT_ID);
    vi.mocked(fetchPaymentIntentStatus).mockRejectedValue(new Error("network"));

    const { result } = renderHook(() => usePayment(redirecting));
    await vi.advanceTimersByTimeAsync(31_000);

    expect(result.current.state.phase).toBe("unconfirmed");
  });

  it("keeps the stored payment when a declined screen is closed", async () => {
    const { result } = await renderSubscribed();
    report(widgetCallbacks(), "fail");
    expect(result.current.state.phase).toBe("declined");

    result.current.reset();

    expect(entries.get(STORED_KEY)).toBe(INTENT_ID);
  });

  it("is unconfirmed, not declined, when a reported payment reads failed", async () => {
    vi.mocked(startPaymentIntent).mockResolvedValue(intent(inMinutes(0.05)));
    const { result } = await renderSubscribed();
    vi.mocked(fetchPaymentIntentStatus).mockResolvedValue(answer("failed"));

    report(widgetCallbacks(), "success");
    await vi.advanceTimersByTimeAsync(10_000);

    expect(result.current.state.phase).toBe("unconfirmed");
    expect(entries.get(STORED_KEY)).toBe(INTENT_ID);
  });

  it("does not redirect a user who has left the page", async () => {
    const { unmount } = await renderSubscribed();
    vi.mocked(fetchPaymentIntentStatus).mockResolvedValue(answer("succeeded"));
    report(widgetCallbacks(), "success");
    await vi.advanceTimersByTimeAsync(0);

    unmount();
    await vi.advanceTimersByTimeAsync(2000);

    expect(update).toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it("still calls back when the screen is closed as the success is finished", async () => {
    const onSucceeded = vi.fn();
    const { result } = await renderSubscribed({
      source: "paywall",
      onSucceeded,
    });
    vi.mocked(fetchPaymentIntentStatus).mockResolvedValue(answer("succeeded"));
    report(widgetCallbacks(), "success");
    await vi.advanceTimersByTimeAsync(0);

    result.current.reset();
    await vi.advanceTimersByTimeAsync(2000);

    expect(onSucceeded).toHaveBeenCalledTimes(1);
    expect(result.current.state.phase).toBe("idle");
  });

  it("shows nothing for a success reported after the screen was closed", async () => {
    const { result } = await renderSubscribed();
    const callbacks = widgetCallbacks();

    result.current.reset();
    report(callbacks, "success");
    await vi.advanceTimersByTimeAsync(0);

    expect(result.current.state.phase).toBe("idle");
    expect(entries.get(STORED_KEY)).toBe(INTENT_ID);
  });

  it("keeps the wait on screen when the widget closes after the success", async () => {
    const { result } = await renderSubscribed();

    report(widgetCallbacks(), "success");
    completeWidget(widgetCallbacks());

    expect(result.current.state).toMatchObject({
      phase: "waiting",
      isLoading: true,
    });
  });

  it.each([
    ["a closed widget", completeWidget],
    ["a declined card", (callbacks: Callbacks) => report(callbacks, "fail")],
  ])("follows a success reported after %s", async (_name, first) => {
    const { result } = await renderSubscribed();

    first(widgetCallbacks());
    report(widgetCallbacks(), "success");

    expect(result.current.state).toMatchObject({
      phase: "waiting",
      isPaidInWidget: true,
    });
  });

  it("calls a cancelled widget a decline by default", async () => {
    const { result } = await renderSubscribed();

    cancelWidget(widgetCallbacks());

    expect(result.current.state.phase).toBe("declined");
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it("goes back to idle on a cancel when it is not a decline, then follows a success", async () => {
    const { result } = await renderSubscribed({
      ...redirecting,
      isCancelDeclined: false,
    });

    cancelWidget(widgetCallbacks());
    completeWidget(widgetCallbacks());

    expect(result.current.state).toMatchObject({ phase: "idle", error: null });
    expect(toast).not.toHaveBeenCalled();

    report(widgetCallbacks(), "success");
    expect(result.current.state.phase).toBe("waiting");
  });

  it("shows nothing when a declined card is all a follow finds", async () => {
    const { result } = await renderSubscribed();
    report(widgetCallbacks(), "fail");
    vi.mocked(fetchPaymentIntentStatus).mockRejectedValueOnce(
      new Error("network")
    );
    vi.mocked(fetchPaymentIntentStatus).mockResolvedValue(answer("failed"));

    await returnToTab();
    await vi.advanceTimersByTimeAsync(31_000);

    expect(result.current.state.phase).toBe("idle");
    expect(trackedNames()).not.toContain("payment_unconfirmed");
    expect(entries.get(STORED_KEY)).toBe(INTENT_ID);
  });

  it.each([
    ["a cancel", cancelWidget],
    ["a completion without success", completeWidget],
  ])("stops a recovery follow on %s of the widget", async (_name, close) => {
    const { result } = await renderSubscribed({
      ...redirecting,
      isCancelDeclined: false,
    });
    vi.mocked(fetchPaymentIntentStatus).mockRejectedValueOnce(
      new Error("network")
    );
    await returnToTab();

    close(widgetCallbacks());
    await vi.advanceTimersByTimeAsync(5000);

    expect(result.current.state.phase).toBe("idle");
    expect(entries.get(STORED_KEY)).toBe(INTENT_ID);
  });

  it("tells a refused create to a screen whose effects ran again meanwhile", async () => {
    vi.mocked(startPaymentIntent).mockRejectedValue(new Error("refused"));
    const { result } = renderHook(() => usePayment(redirecting));

    const submitting = result.current.subscribe("basic_monthly");
    runEffectsAgain();
    await submitting;

    expect(result.current.state.phase).toBe("create_failed");
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it("opens the widget for a screen whose effects ran again meanwhile", async () => {
    const { result } = renderHook(() => usePayment(redirecting));

    const submitting = result.current.subscribe("basic_monthly");
    runEffectsAgain();
    await submitting;

    expect(openPaymentWidget).toHaveBeenCalledTimes(1);
    expect(result.current.state.phase).toBe("waiting");
  });

  it("opens no widget and says nothing once the page is left", async () => {
    const { result, unmount } = renderHook(() => usePayment(redirecting));

    const submitting = result.current.subscribe("basic_monthly");
    unmount();
    await submitting;

    expect(openPaymentWidget).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });

  it("shows a declined payment without a toast when failure toasts are off", async () => {
    const { result } = await renderSubscribed({
      ...redirecting,
      hasFailureToasts: false,
    });

    report(widgetCallbacks(), "fail");

    expect(result.current.state.phase).toBe("declined");
    expect(toast).not.toHaveBeenCalled();
  });

  it("keeps the success toast when failure toasts are off", async () => {
    await renderSubscribed({ ...redirecting, hasFailureToasts: false });
    vi.mocked(fetchPaymentIntentStatus).mockResolvedValue(answer("succeeded"));

    report(widgetCallbacks(), "success");
    await vi.advanceTimersByTimeAsync(2000);

    expect(toast).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ type: "success" })
    );
  });

  it("is never declined by a failure that follows the widget's success", async () => {
    const { result } = await renderSubscribed();

    report(widgetCallbacks(), "success");
    report(widgetCallbacks(), "fail");

    expect(result.current.state).toMatchObject({
      phase: "waiting",
      isPaidInWidget: true,
    });
    expect(toast).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(31_000);
    expect(result.current.state.phase).toBe("unconfirmed");
  });

  it("remembers a payment reported after the screen was closed", async () => {
    const { result } = await renderSubscribed();
    result.current.reset();

    report(widgetCallbacks(), "success");

    expect(entries.get("payment_paid_intent_id")).toBe(INTENT_ID);
  });

  it("ends a paid payment unconfirmed, never declined, after a reload", async () => {
    storeOpened(INTENT_ID);
    entries.set("payment_paid_intent_id", INTENT_ID);
    vi.mocked(fetchPaymentIntentStatus).mockResolvedValue(answer("failed"));

    const { result } = renderHook(() => usePayment(redirecting));
    await vi.advanceTimersByTimeAsync(31_000);

    expect(result.current.state.phase).toBe("unconfirmed");
    expect(toast).not.toHaveBeenCalled();
    expect(entries.get(STORED_KEY)).toBe(INTENT_ID);
  });

  it("follows a paid payment that still reads pending after a reload", async () => {
    storeOpened(INTENT_ID);
    entries.set("payment_paid_intent_id", INTENT_ID);

    const { result } = renderHook(() => usePayment(redirecting));
    await vi.advanceTimersByTimeAsync(31_000);

    expect(result.current.state.phase).toBe("unconfirmed");
  });

  it("follows a payment made in another tab when it returns to a declined screen", async () => {
    storeOpened(INTENT_ID);
    vi.mocked(fetchPaymentIntentStatus).mockResolvedValue(answer("failed"));
    const { result } = renderHook(() => usePayment(redirecting));
    await vi.advanceTimersByTimeAsync(0);
    expect(result.current.state.phase).toBe("declined");
    entries.set("payment_paid_intent_id", INTENT_ID);

    await returnToTab();

    expect(result.current.state.phase).toBe("waiting");
    await vi.advanceTimersByTimeAsync(31_000);
    expect(result.current.state.phase).toBe("unconfirmed");

    // Closed: the next return to the tab does not bring it back.
    result.current.reset();
    await returnToTab();
    expect(result.current.state.phase).toBe("idle");
  });

  it("does not report a dismissed decline after a reload, yet follows a late success", async () => {
    vi.mocked(fetchPaymentIntentStatus).mockResolvedValue(answer("failed"));
    const first = await renderSubscribed();
    report(widgetCallbacks(), "fail");

    first.result.current.reset();
    const reloaded = renderHook(() => usePayment(redirecting));
    await vi.advanceTimersByTimeAsync(0);

    expect(reloaded.result.current.state.phase).toBe("idle");
    expect(entries.get(STORED_KEY)).toBe(INTENT_ID);

    vi.mocked(fetchPaymentIntentStatus).mockResolvedValue(answer("succeeded"));
    await returnToTab();
    await vi.advanceTimersByTimeAsync(2000);
    expect(reloaded.result.current.state.phase).toBe("succeeded");
  });
});
