"use client";

import { useEffect, useRef, useState } from "react";
import { usePayment } from "@/app/(auth)/manage-subscription/hooks/use-payment";
import {
  clearStoredPaymentOf,
  getStoredPaymentIntent,
} from "@/app/(auth)/manage-subscription/utils/payment-utils";
import type { RecoveredTopup } from "@/app/account/_components/run-topup-recovery-check";
import { clearStoredTopupOf } from "@/app/account/_components/top-up-recovery";
import { useTopupFlow } from "@/app/account/_components/use-topup-flow";
import { useTopupRecovery } from "@/app/account/_components/use-topup-recovery";
import { trackPaymentSucceeded } from "@/client/shared/analytics/track-payment";
import { fetchPaymentIntentStatus } from "@/client/shared/api/payment-intent";
import type {
  PaymentIntentStatusDto,
  PaywallDto,
} from "@/client/shared/api/types";
import { useStableCallback } from "@/hooks/use-stable-callback";
import {
  RUB_MINOR_UNITS,
  TOPUP_MIN_MAJOR_UNITS,
} from "@/lib/billing/constants";
import { majorToMinorUnits, minorToMajorUnits } from "@/lib/billing/money";
import { clientLog } from "@/lib/client-logger";
import {
  clearPaymentMarker,
  holdPayment,
  isPaymentMarkerKey,
  markPaymentStarted,
  type PaywallPaymentKind,
  readPaymentMarker,
} from "./paywall-payment-marker";
import {
  derivePaywallView,
  isTopupReported,
  type PaywallLevel,
  type PaywallSuccess,
  type PaywallView,
  type StoredUnconfirmed,
} from "./paywall-view";

const DEFAULT_TOPUP_MAJOR = 500;

/**
 * A widget the user only closed is no declined payment: the window goes back
 * to its level. Both payment flows take the option from here.
 */
const FLOW_OPTIONS = {
  source: "paywall",
  isCancelDeclined: false,
} as const;

/** Screens a payment recovered by itself may replace while the window is shut. */
const RESTING_VIEWS: ReadonlySet<PaywallView["name"]> = new Set([
  "offer",
  "topup",
  "unconfirmed",
]);
const RECOVERED_VIEWS: ReadonlySet<PaywallView["name"]> = new Set([
  "processing",
  "declined",
  "success",
]);

const toSubscriptionSuccess = (
  status: PaymentIntentStatusDto
): PaywallSuccess => ({
  kind: "subscription",
  amountMinor: status.amount.amountMinor,
  balanceMinor: status.balance?.total.amountMinor ?? null,
  nextChargeAt:
    status.subscription?.nextPayment?.date ??
    status.subscription?.currentPeriodEnd ??
    null,
});

const readStoredUnconfirmed = (userId: string): StoredUnconfirmed | null => {
  const marker = readPaymentMarker(userId);

  return marker?.intentId
    ? {
        intentId: marker.intentId,
        kind: marker.kind,
        isChecking: false,
        hasRechecked: false,
      }
    : null;
};

/**
 * Both payments of the window, and what it shows of them. Mounted only for an
 * account that looks at the window or has a payment to finish in it.
 */
export const usePaywallPayments = ({
  userId,
  paywall,
  priceMinor,
  isOpen,
  onPaid,
  onRecovered,
}: {
  userId: string;
  paywall: PaywallDto | undefined;
  priceMinor: number | null;
  isOpen: boolean;
  /** The balance and who may see the window have changed. */
  onPaid: () => void;
  /** A payment of before shows up while the window is shut. */
  onRecovered: () => void;
}) => {
  const [level, setLevel] = useState<PaywallLevel>("offer");
  const [success, setSuccess] = useState<PaywallSuccess | null>(null);
  const [stored, setStored] = useState(() => readStoredUnconfirmed(userId));
  /** The top-up the widget reported: its success screen carries no id. */
  const reportedTopupRef = useRef<string | undefined>(undefined);

  /** The marker as it is now: this tab's or another's payment may be held. */
  const readStored = useStableCallback((): StoredUnconfirmed | null => {
    const fresh = readStoredUnconfirmed(userId);
    setStored((current) =>
      current && current.intentId === fresh?.intentId ? current : fresh
    );

    return fresh;
  });

  useEffect(() => {
    if (isOpen) {
      readStored();
    }
  }, [isOpen, readStored]);

  useEffect(() => {
    const handleStorage = (event: StorageEvent): void => {
      if (isPaymentMarkerKey(userId, event.key)) {
        readStored();
      }
    };
    window.addEventListener("storage", handleStorage);

    return () => window.removeEventListener("storage", handleStorage);
  }, [userId, readStored]);

  /** A payment is over for good: its hold goes. */
  const settle = (intentId: string | undefined): void => {
    clearPaymentMarker(userId, intentId);
    setStored(readStoredUnconfirmed(userId));
  };
  const [recoveredTopup, setRecoveredTopup] = useState<RecoveredTopup | null>(
    null
  );

  /**
   * A recovered top-up names no intent, and may not be the held one: ask about
   * the held one itself before letting go of it.
   */
  const settleHeldTopup = async (): Promise<void> => {
    const held = readStoredUnconfirmed(userId);
    if (held?.kind !== "topup") {
      return;
    }
    try {
      const status = await fetchPaymentIntentStatus(held.intentId);
      if (status.status === "succeeded") {
        settle(held.intentId);
      }
    } catch (error) {
      clientLog.info("[Paywall] Could not check the payment", {
        message: error instanceof Error ? error.name : "unknown",
      });
    }
  };

  const payment = usePayment({
    ...FLOW_OPTIONS,
    hasToasts: false,
    onSucceeded: (status) => {
      setSuccess(toSubscriptionSuccess(status));
      settle(status.id);
      onPaid();
    },
  });

  const topupMin = paywall?.topup?.min.amountMinor;
  const minAmountMajor =
    topupMin === undefined
      ? TOPUP_MIN_MAJOR_UNITS
      : minorToMajorUnits(topupMin, RUB_MINOR_UNITS);
  const flow = useTopupFlow({
    ...FLOW_OPTIONS,
    isOpen,
    minAmountMajor,
    minorUnits: RUB_MINOR_UNITS,
    defaultAmountMajor: DEFAULT_TOPUP_MAJOR,
    hasAlternativePaymentMethods:
      paywall?.hasAlternativePaymentMethods ?? false,
    hasFirstPaymentBonus: paywall?.hasFirstPaymentBonus ?? false,
    recoveredTopup,
    // The balance alone: a success re-reads the rest below.
    onBalanceChanged: onPaid,
  });

  useTopupRecovery({
    source: "paywall",
    isDialogOpen: isOpen,
    onRecovered: (recovered) => {
      setRecoveredTopup(recovered);
      settleHeldTopup();
      onPaid();
    },
  });

  const view = derivePaywallView({
    level,
    subscription: payment.state,
    success,
    topup: flow.stage,
    topupError: flow.submitError,
    priceMinor,
    topupToMinor: (amountMajor) =>
      majorToMinorUnits(amountMajor, RUB_MINOR_UNITS),
    stored,
  });

  /** The subscription intent the widget reported and nobody confirmed yet. */
  const isSubscriptionHeld =
    payment.state.phase === "unconfirmed" ||
    (payment.state.phase === "waiting" && payment.state.isPaidInWidget);

  // Kept from the report on, so that neither a reload nor another tab offers
  // to pay again.
  useEffect(() => {
    const intentId = isSubscriptionHeld
      ? getStoredPaymentIntent()?.intentId
      : undefined;
    if (intentId) {
      holdPayment(userId, "subscription", intentId);
    }
  }, [userId, isSubscriptionHeld]);

  const previousStageRef = useRef(flow.stage);
  const isTopupPaid = flow.stage.name === "success";
  const settleRef = useRef(settle);
  settleRef.current = settle;
  const onPaidRef = useRef(onPaid);
  onPaidRef.current = onPaid;

  useEffect(() => {
    const previous = previousStageRef.current;
    const stage = flow.stage;
    previousStageRef.current = stage;
    if (
      (stage.name === "processing" || stage.name === "unconfirmed") &&
      isTopupReported(previous, stage)
    ) {
      reportedTopupRef.current = stage.intentId;
      holdPayment(userId, "topup", stage.intentId);
    }
  }, [userId, flow.stage]);

  useEffect(() => {
    if (isTopupPaid) {
      settleRef.current(reportedTopupRef.current);
      onPaidRef.current();
    }
  }, [isTopupPaid]);

  const previousViewRef = useRef(view.name);
  const onRecoveredRef = useRef(onRecovered);
  onRecoveredRef.current = onRecovered;
  useEffect(() => {
    const previous = previousViewRef.current;
    previousViewRef.current = view.name;
    if (
      !isOpen &&
      RESTING_VIEWS.has(previous) &&
      RECOVERED_VIEWS.has(view.name)
    ) {
      onRecoveredRef.current();
    }
  }, [view.name, isOpen]);

  const recheckStored = async (): Promise<void> => {
    if (!stored || stored.isChecking) {
      return;
    }
    setStored({ ...stored, isChecking: true });
    try {
      const status = await fetchPaymentIntentStatus(stored.intentId);
      if (status.status === "succeeded") {
        trackPaymentSucceeded(stored.kind, status, "paywall");
        setSuccess(
          stored.kind === "subscription"
            ? toSubscriptionSuccess(status)
            : {
                kind: "topup",
                amountMinor: status.amount.amountMinor,
                balanceMinor: status.balance?.total.amountMinor ?? null,
                nextChargeAt: null,
              }
        );
        settle(stored.intentId);
        clearStoredPaymentOf(stored.intentId);
        clearStoredTopupOf(stored.intentId);
        onPaid();
        return;
      }
    } catch (error) {
      clientLog.info("[Paywall] Could not check the payment", {
        message: error instanceof Error ? error.name : "unknown",
      });
    }
    setStored({ ...stored, isChecking: false, hasRechecked: true });
  };

  const recheck = async (): Promise<void> => {
    if (payment.state.phase === "unconfirmed") {
      await payment.recheck();
    } else if (flow.stage.name === "unconfirmed") {
      await flow.recheck();
    } else {
      await recheckStored();
    }
  };

  /**
   * True: a reported payment is unresolved, here or in another tab, so no
   * intent is made and its screen is shown instead.
   */
  const isPaymentHeld = (kind: PaywallPaymentKind): boolean => {
    if (readStored()) {
      payment.reset();
      flow.reset();
      return true;
    }
    markPaymentStarted(userId, kind);

    return false;
  };

  const subscribe = (planCode: string): void => {
    if (isPaymentHeld("subscription")) {
      return;
    }
    flow.reset();
    setSuccess(null);
    payment.subscribe(planCode);
  };

  const submitTopup = (): void => {
    if (isPaymentHeld("topup")) {
      return;
    }
    payment.reset();
    setSuccess(null);
    flow.submit();
  };

  /** Drops whatever the flows show and goes back to the first level. */
  const startOver = (): void => {
    payment.reset();
    flow.reset();
    setSuccess(null);
    setRecoveredTopup(null);
    setLevel("offer");
    readStored();
  };

  /**
   * «Не ждать». True: the payment was reported, so the window stays on «not
   * confirmed yet». False: there was nothing to wait for.
   */
  const stopWaiting = (): boolean =>
    payment.state.phase === "idle"
      ? flow.stopWaiting() === "unconfirmed"
      : payment.stopWaiting();

  /**
   * What closing the window does to the payments. An unconfirmed one stays: it
   * is shown again, not a pay button.
   */
  const leave = (): void => {
    if (view.name === "unconfirmed") {
      return;
    }
    if (view.name === "processing" && stopWaiting()) {
      return;
    }
    if (view.name === "declined" || view.name === "success") {
      clearPaymentMarker(userId);
    }
    startOver();
  };

  const retryDeclined = (): void => {
    const isTopup = view.name === "declined" && view.kind === "topup";
    payment.reset();
    flow.retry();
    clearPaymentMarker(userId);
    setLevel(isTopup ? "topup" : "offer");
  };

  return {
    view,
    topupAmount: flow.amount,
    minAmountMajor,
    bonusQuoteMinor: flow.bonusQuoteMinor,
    bonusPromisedMinor: flow.bonusPromisedMinor,
    setLevel,
    subscribe,
    submitTopup,
    recheck,
    stopWaiting,
    leave,
    startOver,
    retryDeclined,
  };
};
