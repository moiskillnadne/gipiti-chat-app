"use client";

import useSWR, { type SWRConfiguration, type SWRResponse } from "swr";
import { api } from "@/client/shared/api/orpc-client";
import { BILLING_BALANCE_SWR_KEY } from "@/client/shared/api/swr-keys";
import type { BillingBalanceDto } from "@/client/shared/api/types";

const fetchBillingBalance = (): Promise<BillingBalanceDto> =>
  api.me.billing.balance.get();

/**
 * Reads the caller's balance and spend progress from v1. Every component that
 * calls it shares one SWR key, so one request serves them all.
 */
export const useBillingBalance = (
  config?: SWRConfiguration<BillingBalanceDto>
): SWRResponse<BillingBalanceDto> =>
  useSWR<BillingBalanceDto>(
    BILLING_BALANCE_SWR_KEY,
    fetchBillingBalance,
    config
  );
