"use client";

import { useEffect, useRef } from "react";
import useSWR, { useSWRConfig } from "swr";
import {
  type PlanOffer,
  pickOfferedPlan,
} from "@/app/(auth)/manage-subscription/_lib/pick-offered-plan";
import { api } from "@/client/shared/api/orpc-client";
import {
  BILLING_BALANCE_SWR_KEY,
  PAYWALL_SWR_KEY,
} from "@/client/shared/api/swr-keys";
import type { BillingBalanceDto, PaywallDto } from "@/client/shared/api/types";
import { useStableCallback } from "@/hooks/use-stable-callback";
import { clientLog } from "@/lib/client-logger";

const PLANS_SWR_KEY = ["v1", "plans"] as const;

/** Read once and quietly: a failure leaves the chat as it is today. */
const QUIET_READ = {
  revalidateOnFocus: false,
  revalidateOnReconnect: false,
  shouldRetryOnError: false,
} as const;

export type PaywallOfferState =
  | { name: "loading" }
  | { name: "failed" }
  | { name: "ready"; offer: PlanOffer };

const toOfferState = (
  offer: PlanOffer | null | undefined,
  hasFailed: boolean
): PaywallOfferState => {
  if (offer) {
    return { name: "ready", offer };
  }

  return hasFailed || offer === null ? { name: "failed" } : { name: "loading" };
};

export type PaywallData = {
  paywall: PaywallDto | undefined;
  balance: BillingBalanceDto | undefined;
  offerState: PaywallOfferState;
  reloadOffer: () => void;
  /** The balance as the server has it now, or the last known one. */
  refreshBalance: () => Promise<BillingBalanceDto | undefined>;
  /** After a payment: the balance and who may see the window have changed. */
  refreshAfterPayment: () => void;
};

/**
 * What the window is shown with. The balance and the price are read only for
 * an account that may see it (`isRequested`: or is looking at it).
 */
export const usePaywallData = ({
  userId,
  isRequested,
}: {
  userId: string | undefined;
  isRequested: boolean;
}): PaywallData => {
  const { mutate } = useSWRConfig();
  const { data: cached } = useSWR<PaywallDto>(
    userId ? PAYWALL_SWR_KEY : null,
    () => api.me.paywall.get(),
    // Every answer counts as new, also one that says what the last one said.
    { ...QUIET_READ, compare: Object.is }
  );
  // What the cache held when the layout appeared may be from before a payment
  // made on another screen: until the server answers again, nobody is eligible.
  const staleRef = useRef<{ value: PaywallDto | undefined } | null>(null);
  if (userId && staleRef.current === null) {
    staleRef.current = { value: cached };
  }
  const paywall = cached === staleRef.current?.value ? undefined : cached;
  const isActive = isRequested || paywall?.isEligible === true;
  const { data: balance } = useSWR<BillingBalanceDto>(
    isActive ? BILLING_BALANCE_SWR_KEY : null,
    () => api.me.billing.balance.get(),
    QUIET_READ
  );
  const plans = useSWR(
    isActive ? PLANS_SWR_KEY : null,
    () => api.plans.list(),
    QUIET_READ
  );
  // A new epoch is a new credit, perhaps a payment made in another tab.
  const epochKey = balance?.spend?.epochKey;
  const epochRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!epochKey) {
      return;
    }
    if (epochRef.current && epochRef.current !== epochKey) {
      mutate(PAYWALL_SWR_KEY);
    }
    epochRef.current = epochKey;
  }, [epochKey, mutate]);

  const offer = plans.data ? pickOfferedPlan(plans.data.items) : undefined;

  const refreshBalance = useStableCallback(async () => {
    try {
      const fresh = await api.me.billing.balance.get();
      await mutate(BILLING_BALANCE_SWR_KEY, fresh, { revalidate: false });

      return fresh;
    } catch (error) {
      clientLog.info("[Paywall] Could not re-read the balance", {
        message: error instanceof Error ? error.name : "unknown",
      });

      return balance;
    }
  });
  const reloadOffer = useStableCallback(() => {
    plans.mutate();
  });
  const refreshAfterPayment = useStableCallback(() => {
    mutate(BILLING_BALANCE_SWR_KEY);
    mutate(PAYWALL_SWR_KEY);
  });

  return {
    paywall,
    balance,
    offerState: toOfferState(
      offer,
      plans.error !== undefined && !plans.isValidating
    ),
    reloadOffer,
    refreshBalance,
    refreshAfterPayment,
  };
};
