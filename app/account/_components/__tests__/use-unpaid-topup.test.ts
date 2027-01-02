import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@/app/(auth)/_components/external/__tests__/hook-harness";
import { checkStatusWithDeadline } from "../check-status-with-deadline";
import {
  getStoredTopup,
  muteStoredTopupOf,
  storeTopup,
} from "../top-up-recovery";
import { resolveTopupRetry, useUnpaidTopup } from "../use-unpaid-topup";

vi.mock("@/app/account/_components/check-status-with-deadline", () => ({
  checkStatusWithDeadline: vi.fn(),
}));
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(
    await import("@/app/(auth)/manage-subscription/hooks/__tests__/react-hooks")
  ).reactHooks,
}));

const ENTRY = {
  intentId: "7f0c1b9e-3d1a-4c55-9a52-0d6f3b1c2e44",
  expiresAt: "2030-01-01T12:30:00.000Z",
  amountMajor: 500,
};
const UNPAID = { intentId: ENTRY.intentId, amountMajor: 500 };
const NOW = new Date("2030-01-01T12:10:00.000Z");

let view: EventTarget;

const renderCard = (isDialogOpenRef = { current: false }) => {
  const onPaid = vi.fn();
  const onPay = vi.fn();
  const rendered = renderHook(() =>
    useUnpaidTopup({
      buttonRef: { current: null },
      regionRef: { current: null },
      isDialogOpenRef,
      onPaid,
      onPay,
    })
  );

  return { ...rendered, onPaid, onPay };
};

const answerSucceeded = (during?: () => void): void => {
  vi.mocked(checkStatusWithDeadline).mockImplementation(() => {
    during?.();
    return Promise.resolve({ kind: "succeeded", balanceTotalMinor: 75_000 });
  });
};

describe("the unconfirmed top-up card", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
    const entries = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => entries.set(key, value),
      removeItem: (key: string) => entries.delete(key),
    });
    view = new EventTarget();
    vi.stubGlobal("window", view);
    vi.stubGlobal("document", { activeElement: null });
    storeTopup(ENTRY);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each([
    ["cleared", () => localStorage.removeItem("topup_intent_id")],
    ["muted", () => muteStoredTopupOf(ENTRY.intentId)],
  ])("goes when another tab has %s the payment", (_, change) => {
    const { result } = renderCard();
    result.current.show(UNPAID);

    change();
    view.dispatchEvent(new Event("storage"));

    expect(result.current.unpaidTopup).toBeNull();
  });

  it("stays through an unrelated storage event", () => {
    const { result } = renderCard();
    result.current.show(UNPAID);

    view.dispatchEvent(new Event("storage"));

    expect(result.current.unpaidTopup).toEqual(UNPAID);
  });

  it("shows the success of a payment credited before «Повторить»", async () => {
    const outcome = await resolveTopupRetry({
      unpaid: UNPAID,
      checkStatus: () =>
        Promise.resolve({ kind: "succeeded", balanceTotalMinor: 75_000 }),
      now: () => NOW,
    });

    expect(outcome).toEqual({
      kind: "paid",
      recovered: { amountMajor: 500, balanceTotalMinor: 75_000 },
    });
    // Kept until the success is shown.
    expect(getStoredTopup()).toEqual(ENTRY);
  });

  it("takes the entry as it shows the success", async () => {
    answerSucceeded();
    const { result, onPaid } = renderCard();

    await result.current.retry(UNPAID);

    expect(onPaid).toHaveBeenCalledOnce();
    expect(getStoredTopup()).toBeNull();
  });

  it("keeps the entry of a success answered with the dialog already open", async () => {
    const isDialogOpenRef = { current: false };
    answerSucceeded(() => {
      isDialogOpenRef.current = true;
    });
    const { result, onPaid } = renderCard(isDialogOpenRef);

    await result.current.retry(UNPAID);

    expect(onPaid).not.toHaveBeenCalled();
    expect(getStoredTopup()).toEqual(ENTRY);
  });

  it("shows no success already taken elsewhere", async () => {
    answerSucceeded(() => localStorage.removeItem("topup_intent_id"));
    const { result, onPaid, onPay } = renderCard();

    await result.current.retry(UNPAID);

    expect(onPaid).not.toHaveBeenCalled();
    expect(onPay).not.toHaveBeenCalled();
  });

  it.each(["timeout", "unreachable"] as const)(
    "lets «Повторить» pay after a %s answer",
    async (cause) => {
      const outcome = await resolveTopupRetry({
        unpaid: UNPAID,
        checkStatus: () => Promise.resolve({ kind: "unconfirmed", cause }),
        now: () => NOW,
      });

      expect(outcome).toEqual({ kind: "pay" });
    }
  );

  it("invites no payment muted by another tab meanwhile", async () => {
    muteStoredTopupOf(ENTRY.intentId);

    const outcome = await resolveTopupRetry({
      unpaid: UNPAID,
      checkStatus: () =>
        Promise.resolve({ kind: "unconfirmed", cause: "timeout" }),
      now: () => NOW,
    });

    expect(outcome).toEqual({ kind: "withdrawn" });
  });
});
