"use client";

import useSWR from "swr";
import { api } from "@/client/shared/api/orpc-client";
import {
  getSpendingDaysKey,
  getSpendingKey,
} from "@/client/shared/api/swr-keys";

const SWR_OPTIONS = {
  // The month before stays on screen, dimmed, while the next one loads.
  keepPreviousData: true,
  revalidateOnFocus: false,
  shouldRetryOnError: false,
} as const;

export type MonthRead<TData> = {
  /** The month asked for, or the one before it while that one loads. */
  data: TData | undefined;
  /** `data` is of another month. */
  isStale: boolean;
  /** Set when the month asked for could not be read. */
  error: unknown;
  retry: () => void;
};

const toMonthRead = <TData extends { month: string }>(
  month: string,
  {
    data,
    error,
    mutate,
  }: { data?: TData; error?: unknown; mutate: () => Promise<unknown> }
): MonthRead<TData> => {
  const isStale = data !== undefined && data.month !== month;
  const hasFailed = error !== undefined && (data === undefined || isStale);

  return {
    data: hasFailed ? undefined : data,
    isStale: isStale && !hasFailed,
    error: hasFailed ? error : undefined,
    retry: () => {
      mutate();
    },
  };
};

/** The two reads of a month, which load and fail apart. */
export const useMonthlySpending = (month: string) => {
  const summary = useSWR(
    getSpendingKey(month),
    () => api.me.billing.spending.get({ month }),
    SWR_OPTIONS
  );
  const days = useSWR(
    getSpendingDaysKey(month),
    () => api.me.billing.spending.days.get({ month }),
    SWR_OPTIONS
  );

  return {
    summary: toMonthRead(month, summary),
    days: toMonthRead(month, days),
  };
};
