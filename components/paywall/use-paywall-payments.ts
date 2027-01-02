"use client";

import { useEffect, useRef, useState } from "react";
import type { PaymentPhase } from "@/app/(auth)/manage-subscription/hooks/payment-reducer";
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
  dropSettledHold,
  findReleasedHold,
  holdPayment,
  isPaymentMarkerKey,
  markPaymentStarted,
  type PaywallPaymentKind,
  readHeldValue,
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

/** While the user is busy the window waits this long before asking again. */
const REOPEN_RETRY_MS = 3000;

/** Screens whose outcome may open a shut window by itself. */
const RESTING_VIEWS: ReadonlySet<PaywallView["name"]> = new Set([
  "offer",
  "topup",
  "unconfirmed",
  "processing",
]);
const RECOVERED_VIEWS: ReadonlySet<PaywallView["name"]> = new Set([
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

/** A payment this window did not follow, as its status says it was paid. */
const toStoredSuccess = (
  kind: PaywallPaymentKind,
  status: PaymentIntentStatusDto
): PaywallSuccess =>
  kind === "subscription"
    ? toSubscriptionSuccess(status)
    : {
        kind,
        amountMinor: status.amount.amountMinor,
        balanceMinor: status.balance?.total.amountMinor ?? null,
        nextChargeAt: null,
      };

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
  onResultWaiting,
}: {
  userId: string;
  paywall: PaywallDto | undefined;
  priceMinor: number | null;
  isOpen: boolean;
  /** The balance and who may see the window have changed. */
  onPaid: () => void;
  /**
   * The end of a payment shows up while the window is shut. False: the user is
   * busy, ask again.
   */
  onRecovered: () => boolean;
  /** Whether such an outcome is still waiting to be shown. */
  onResultWaiting: (isWaiting: boolean) => void;
}) => {
  const [level, setLevel] = useState<PaywallLevel>("offer");
  const [success, setSuccess] = useState<PaywallSuccess | null>(null);
  const [stored, setStored] = useState(() => readStoredUnconfirmed(userId));
  /** The intent this window made last, and its widget reports on. */
  const ownIntentRef = useRef<string | undefined>(undefined);
  const phaseRef = useRef<PaymentPhase>("idle");
  /** The top-up the widget reported: its success screen carries no id. */
  const reportedTopupRef = useRef<string | undefined>(undefined);
  /**
   * A hold another tab has let go of, while this one does not know how its
   * payment ended: it still counts as held.
   */
  const releasedRef = useRef<StoredUnconfirmed | null>(null);
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;

  /** A payment is over for good: its hold goes. */
  const settle = (intentId: string | undefined): void => {
    clearPaymentMarker(userId, intentId);
    releasedRef.current = dropSettledHold(releasedRef.current, intentId);
    setStored(readStoredUnconfirmed(userId) ?? releasedRef.current);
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
      // Closed while the success was being finished: refresh, show nothing.
      if (phaseRef.current !== "idle") {
        setSuccess(toSubscriptionSuccess(status));
      }
      settle(status.id);
      onPaid();
    },
  });

  phaseRef.current = payment.state.phase;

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

  /**
   * A reported payment overtakes a declined attempt: that decline is never
   * shown again, as it would invite a second payment.
   */
  const dropDecline = useStableCallback((): void => {
    const isSubscriptionDeclined = payment.state.phase === "declined";
    const isTopupDeclined = flow.stage.name === "declined";
    if (!(isSubscriptionDeclined || isTopupDeclined)) {
      return;
    }
    if (isSubscriptionDeclined) {
      payment.reset();
    }
    if (isTopupDeclined) {
      flow.retry();
    }
    setLevel("offer");
  });

  /** Asks how the payment of a released hold ended. */
  const askReleased = useStableCallback(
    async (released: StoredUnconfirmed): Promise<void> => {
      releasedRef.current = released;
      setStored({ ...released, isChecking: true });
      try {
        const status = await fetchPaymentIntentStatus(released.intentId);
        // Settled by another path while the answer came.
        if (releasedRef.current?.intentId !== released.intentId) {
          return;
        }
        if (status.status === "succeeded") {
          // A shut window only has the account's data to read again.
          if (isOpenRef.current) {
            trackPaymentSucceeded(released.kind, status, "paywall");
            setSuccess(toStoredSuccess(released.kind, status));
          }
          onPaid();
        }
        releasedRef.current = null;
        setStored(readStoredUnconfirmed(userId));
      } catch (error) {
        clientLog.info("[Paywall] Could not check the payment", {
          message: error instanceof Error ? error.name : "unknown",
        });
        if (releasedRef.current?.intentId === released.intentId) {
          setStored({ ...released, isChecking: false, hasRechecked: true });
        }
      }
    }
  );

  /**
   * The marker as it is now: this tab's or another's payment may be held. A
   * hold that `shown` names and the marker has lost is asked about first.
   */
  const readStored = useStableCallback(
    (shown: StoredUnconfirmed | null = stored): StoredUnconfirmed | null => {
      const held = readStoredUnconfirmed(userId);
      // This tab's own flows follow their payment themselves.
      const isFollowedHere =
        ["waiting", "unconfirmed", "succeeded"].includes(payment.state.phase) ||
        ["processing", "unconfirmed", "success"].includes(flow.stage.name);
      const released = isFollowedHere
        ? null
        : findReleasedHold(shown, held?.intentId);
      if (released) {
        if (releasedRef.current?.intentId !== released.intentId) {
          askReleased(released);
        }
        return held ?? released;
      }
      const fresh = held ?? releasedRef.current;
      setStored((current) =>
        current && current.intentId === fresh?.intentId ? current : fresh
      );

      return fresh;
    }
  );

  useEffect(() => {
    if (isOpen) {
      readStored();
    }
  }, [isOpen, readStored]);

  /** Another tab reported a payment: no second one may go on being made here. */
  const stopCreating = useStableCallback((): void => {
    if (payment.state.phase === "creating") {
      payment.reset();
      setLevel("offer");
    }
    if (flow.stage.name === "amount" && flow.stage.isSubmitting) {
      flow.retry();
      setLevel("offer");
    }
  });

  const handleStorage = useStableCallback((event: StorageEvent): void => {
    if (!isPaymentMarkerKey(userId, event.key)) {
      return;
    }
    // Both values come from the event: a tab in the background may get «held»
    // and «gone» before it renders either.
    if (readHeldValue(event.newValue)) {
      dropDecline();
      stopCreating();
    }
    const before = readHeldValue(event.oldValue);
    readStored(
      before ? { ...before, isChecking: false, hasRechecked: false } : stored
    );
  });

  useEffect(() => {
    window.addEventListener("storage", handleStorage);

    return () => window.removeEventListener("storage", handleStorage);
  }, [handleStorage]);

  // A decline that comes while a payment is already held.
  const isDeclineOvertaken =
    stored !== null &&
    (payment.state.phase === "declined" || flow.stage.name === "declined");
  useEffect(() => {
    if (isDeclineOvertaken) {
      dropDecline();
    }
  }, [isDeclineOvertaken, dropDecline]);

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
    // Another tab may have stored its own since: the window's comes first.
    const intentId = isSubscriptionHeld
      ? (ownIntentRef.current ?? getStoredPaymentIntent()?.intentId)
      : undefined;
    if (intentId) {
      holdPayment(userId, "subscription", intentId);
    }
  }, [userId, isSubscriptionHeld]);

  const previousStageRef = useRef(flow.stage);
  const lastProcessingRef = useRef<string | undefined>(undefined);
  const isTopupPaid = flow.stage.name === "success";
  const settleRef = useRef(settle);
  settleRef.current = settle;
  const onPaidRef = useRef(onPaid);
  onPaidRef.current = onPaid;

  useEffect(() => {
    const previous = previousStageRef.current;
    const stage = flow.stage;
    previousStageRef.current = stage;
    if (!(stage.name === "processing" || stage.name === "unconfirmed")) {
      return;
    }
    if (isTopupReported(lastProcessingRef.current, previous, stage)) {
      reportedTopupRef.current = stage.intentId;
      holdPayment(userId, "topup", stage.intentId);
    }
    lastProcessingRef.current = stage.intentId;
  }, [userId, flow.stage]);

  useEffect(() => {
    if (isTopupPaid) {
      settleRef.current(reportedTopupRef.current);
      onPaidRef.current();
    }
  }, [isTopupPaid]);

  const [isReopenDue, setIsReopenDue] = useState(false);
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
      setIsReopenDue(true);
    }
  }, [view.name, isOpen]);

  useEffect(() => {
    onResultWaiting(isReopenDue);

    return () => onResultWaiting(false);
  }, [isReopenDue, onResultWaiting]);

  useEffect(() => {
    if (!isReopenDue) {
      return;
    }
    if (isOpen || !RECOVERED_VIEWS.has(view.name)) {
      setIsReopenDue(false);
      return;
    }
    const attempt = (): void => {
      if (onRecoveredRef.current()) {
        setIsReopenDue(false);
      }
    };
    attempt();
    const timer = setInterval(attempt, REOPEN_RETRY_MS);

    return () => clearInterval(timer);
  }, [isReopenDue, isOpen, view.name]);

  const recheckStored = async (): Promise<void> => {
    if (!stored || stored.isChecking) {
      return;
    }
    setStored({ ...stored, isChecking: true });
    try {
      const status = await fetchPaymentIntentStatus(stored.intentId);
      if (status.status === "succeeded") {
        trackPaymentSucceeded(stored.kind, status, "paywall");
        setSuccess(toStoredSuccess(stored.kind, status));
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
    } else if (stored && releasedRef.current?.intentId === stored.intentId) {
      await askReleased(stored);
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
    ownIntentRef.current = undefined;
    payment.subscribe(planCode).then(() => {
      // The hook does not say which intent it made; it has just stored it.
      ownIntentRef.current = getStoredPaymentIntent()?.intentId;
    });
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
    ownIntentRef.current = undefined;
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
