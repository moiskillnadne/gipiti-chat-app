import type { PaymentState } from "@/app/(auth)/manage-subscription/hooks/payment-reducer";
import type { TopupStage } from "@/app/account/_components/top-up-poll-outcome";
import type { PaywallPaymentKind } from "./paywall-payment-marker";

/** Which of the two levels the user is on while nothing is being paid. */
export type PaywallLevel = "offer" | "topup";

/** A paid payment, as the success screen says it. */
export type PaywallSuccess = {
  kind: PaywallPaymentKind;
  amountMinor: number;
  balanceMinor: number | null;
  /** ISO date of the subscription's next charge. */
  nextChargeAt: string | null;
};

/**
 * A reported payment that is not confirmed, as the browser keeps it: of
 * before a reload or of another tab.
 */
export type StoredUnconfirmed = {
  intentId: string;
  kind: PaywallPaymentKind;
  isChecking: boolean;
  hasRechecked: boolean;
};

export type PaywallView =
  | { name: "offer" | "topup"; isSubmitting: boolean; error: string | null }
  | {
      name: "processing";
      kind: PaywallPaymentKind;
      /** Null when the price is not known. */
      amountMinor: number | null;
    }
  | {
      name: "declined";
      kind: PaywallPaymentKind;
      amountMinor: number | null;
    }
  | {
      name: "unconfirmed";
      kind: PaywallPaymentKind;
      isChecking: boolean;
      hasRechecked: boolean;
    }
  | ({ name: "success" } & PaywallSuccess);

export type PaywallViewInput = {
  level: PaywallLevel;
  subscription: PaymentState;
  /** What the subscription flow reported, once it did. */
  success: PaywallSuccess | null;
  topup: TopupStage;
  topupError: string | null;
  priceMinor: number | null;
  topupToMinor: (amountMajor: number) => number;
  stored: StoredUnconfirmed | null;
};

const fromSubscription = ({
  subscription,
  success,
  priceMinor,
}: PaywallViewInput): PaywallView | null => {
  const waiting: PaywallView = {
    name: "processing",
    kind: "subscription",
    amountMinor: priceMinor,
  };

  switch (subscription.phase) {
    case "waiting":
      return waiting;
    case "succeeded":
      // The facts of the success come a moment after the outcome.
      return success ? { name: "success", ...success } : waiting;
    case "declined":
      return {
        name: "declined",
        kind: "subscription",
        amountMinor: priceMinor,
      };
    case "unconfirmed":
      return {
        name: "unconfirmed",
        kind: "subscription",
        isChecking: subscription.isChecking,
        hasRechecked: subscription.hasRechecked,
      };
    default:
      return null;
  }
};

const fromTopup = ({
  topup,
  topupToMinor,
}: PaywallViewInput): PaywallView | null => {
  switch (topup.name) {
    case "processing":
    case "declined":
      return {
        name: topup.name,
        kind: "topup",
        amountMinor: topupToMinor(topup.amountMajor),
      };
    case "success":
      return {
        name: "success",
        kind: "topup",
        amountMinor: topupToMinor(topup.amountMajor),
        balanceMinor: topup.balanceTotalMinor,
        nextChargeAt: null,
      };
    case "unconfirmed":
      return {
        name: "unconfirmed",
        kind: "topup",
        isChecking: topup.isChecking,
        hasRechecked: topup.hasRechecked,
      };
    default:
      return null;
  }
};

const fromStored = ({
  success,
  stored,
}: PaywallViewInput): PaywallView | null => {
  if (success) {
    return { name: "success", ...success };
  }

  return stored
    ? {
        name: "unconfirmed",
        kind: stored.kind,
        isChecking: stored.isChecking,
        hasRechecked: stored.hasRechecked,
      }
    : null;
};

/**
 * Whether the top-up flow has just shown that the widget reported its payment.
 * `useTopupFlow` does not say so: it writes «processing» when the widget opens
 * and writes it anew when the widget reports success, whatever it showed in
 * between (a widget closed first, or a declined card).
 */
export const isTopupReported = (
  /** The intent last seen in «processing». */
  lastProcessingId: string | undefined,
  previous: TopupStage,
  next: TopupStage
): boolean => {
  if (next.name === "unconfirmed") {
    return true;
  }

  return (
    next.name === "processing" &&
    previous !== next &&
    next.intentId === lastProcessingId
  );
};

/**
 * The screen of the window. A payment under way comes before a kept
 * unconfirmed one, and both before the offer. A kept one also hides a
 * «declined» screen, which would offer to pay again.
 */
export const derivePaywallView = (input: PaywallViewInput): PaywallView => {
  const flowView = fromSubscription(input) ?? fromTopup(input);
  const kept = fromStored(input);
  const paying =
    flowView && !(flowView.name === "declined" && input.stored)
      ? flowView
      : (kept ?? flowView);
  if (paying) {
    return paying;
  }
  const isTopupLevel = input.level === "topup";
  const subscriptionError =
    input.subscription.phase === "create_failed"
      ? input.subscription.error
      : null;

  return {
    name: input.level,
    isSubmitting: isTopupLevel
      ? input.topup.name === "amount" && input.topup.isSubmitting
      : input.subscription.phase === "creating",
    error: isTopupLevel ? input.topupError : subscriptionError,
  };
};
