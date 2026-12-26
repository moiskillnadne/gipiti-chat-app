"use client";

import useSWRInfinite from "swr/infinite";
import { api } from "@/client/shared/api/orpc-client";
import {
  getTransactionPageKey,
  type TransactionPageKey,
  type TransactionSourceFilter,
} from "@/client/shared/api/swr-keys";
import type { TransactionListDto } from "@/client/shared/api/types";

const fetchPage = ([
  ,
  ,
  ,
  ,
  limit,
  cursor,
  source,
]: TransactionPageKey): Promise<TransactionListDto> =>
  api.me.billing.transactions.list({
    limit,
    cursor: cursor ?? undefined,
    ...(source ? { source } : {}),
  });

/** The keys of the pages of one source. */
export const getOperationsPageKey =
  (source: TransactionSourceFilter) =>
  (
    index: number,
    previous: TransactionListDto | null
  ): TransactionPageKey | null => {
    if (index === 0) {
      return getTransactionPageKey(null, source);
    }

    return previous?.nextCursor
      ? getTransactionPageKey(previous.nextCursor, source)
      : null;
  };

/** The operations of one source, a page more at a time. */
export const useOperations = (source: TransactionSourceFilter) => {
  const { data, error, isValidating, size, setSize, mutate } = useSWRInfinite(
    getOperationsPageKey(source),
    fetchPage,
    { revalidateOnFocus: false, shouldRetryOnError: false }
  );
  const pages = data ?? [];
  const isLoadingMore = isValidating && size > pages.length;

  return {
    items: pages.flatMap((page) => page.items),
    isLoaded: data !== undefined,
    isLoadingMore,
    hasMore: Boolean(pages.at(-1)?.nextCursor),
    error: error as unknown,
    loadMore: () => {
      setSize(size + 1);
    },
    retry: (): Promise<unknown> => mutate(),
  };
};
