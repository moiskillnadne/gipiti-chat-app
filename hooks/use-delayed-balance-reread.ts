"use client";

import { useEffect, useMemo } from "react";
import { useSWRConfig } from "swr";

import { BILLING_BALANCE_SWR_KEY } from "@/client/shared/api/swr-keys";
import { createDelayedCall } from "@/lib/billing/create-delayed-call";

// The server charges a stopped turn after the client has already let it go.
const STOPPED_TURN_CHARGE_DELAY_MS = 5000;

/** Re-reads the shared balance once, a few seconds after being asked. */
export const useDelayedBalanceReread = (): (() => void) => {
  const { mutate } = useSWRConfig();
  const delayed = useMemo(
    () =>
      createDelayedCall(() => {
        mutate(BILLING_BALANCE_SWR_KEY);
      }, STOPPED_TURN_CHARGE_DELAY_MS),
    [mutate]
  );

  useEffect(() => delayed.cancel, [delayed]);

  return delayed.schedule;
};
