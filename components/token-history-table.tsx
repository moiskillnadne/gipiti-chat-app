"use client";

import { useReducedMotion } from "framer-motion";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useRef, useState } from "react";
import useSWR from "swr";
import { getApiErrorMessageKey } from "@/client/shared/api/errors";
import { api } from "@/client/shared/api/orpc-client";
import {
  getTransactionPageKey,
  TRANSACTION_PAGE_SIZE,
  type TransactionPageKey,
} from "@/client/shared/api/swr-keys";
import type { TransactionListDto } from "@/client/shared/api/types";
import {
  type CursorStack,
  EMPTY_CURSOR_STACK,
  getCurrentCursor,
  getPageIndex,
  getPageRange,
  popCursor,
  pushCursor,
} from "@/components/token-history-pager";
import { toHistoryRow } from "@/components/token-history-row";
import { TokenHistorySkeleton } from "@/components/token-history-skeleton";
import { HistoryList, HistoryTable } from "@/components/token-history-views";
import { Button } from "@/components/ui/button";
import { resolveScrollBehavior } from "@/lib/dom/scroll-behavior";
import { useTranslations } from "@/lib/i18n/translate";

const fetchTransactionPage = ([
  ,
  ,
  ,
  ,
  limit,
  cursor,
]: TransactionPageKey): Promise<TransactionListDto> =>
  api.me.billing.transactions.list({ limit, cursor: cursor ?? undefined });

export function TokenHistoryTable() {
  const t = useTranslations("auth.subscription.history");
  const tErrors = useTranslations("errors");
  const [cursorStack, setCursorStack] =
    useState<CursorStack>(EMPTY_CURSOR_STACK);
  const rootRef = useRef<HTMLDivElement>(null);
  const shouldReduceMotion = useReducedMotion();

  const { data, error, isLoading } = useSWR(
    getTransactionPageKey(getCurrentCursor(cursorStack)),
    fetchTransactionPage,
    { revalidateOnFocus: false, shouldRetryOnError: false }
  );

  if (isLoading) {
    return <TokenHistorySkeleton />;
  }

  /** Changes the page and, if the history card's top has scrolled away, brings it back. */
  const goToPage = (nextStack: CursorStack) => {
    setCursorStack(nextStack);
    const card =
      rootRef.current?.closest("[data-history-card]") ?? rootRef.current;
    if (!card || card.getBoundingClientRect().top >= 0) {
      return;
    }
    card.scrollIntoView({
      behavior: resolveScrollBehavior("smooth", shouldReduceMotion),
      block: "start",
    });
  };

  const items = data?.items ?? [];
  const rows = items.map(toHistoryRow);
  const total = data?.totalCount ?? 0;
  const nextCursor = data?.nextCursor ?? null;
  const pageIndex = getPageIndex(cursorStack);
  const range = getPageRange({
    pageIndex,
    pageSize: TRANSACTION_PAGE_SIZE,
    itemCount: items.length,
  });
  // A failed read with nothing to show says why, instead of "no transactions".
  const loadError = data ? null : (error ?? null);
  // The pager stays while the user is past the first page, even if deletions
  // brought the total under one page, so they can still go back.
  const hasPager = total > TRANSACTION_PAGE_SIZE || pageIndex > 0;

  return (
    <div className="space-y-4" ref={rootRef}>
      {/* The five columns need ~770px, so below lg each row becomes a two-line list item */}
      {loadError ? (
        <p className="py-8 text-center text-destructive text-sm" role="alert">
          {tErrors(getApiErrorMessageKey(loadError) ?? "api.unknown")}
        </p>
      ) : (
        <>
          <HistoryList rows={rows} />
          <HistoryTable rows={rows} />
        </>
      )}

      {hasPager && (
        <div className="flex items-center justify-between gap-4">
          {range && (
            <p className="text-muted-foreground text-sm">
              {t("pagination.showing", { ...range, total })}
            </p>
          )}
          <div className="ml-auto flex gap-2">
            <Button
              aria-label={t("pagination.previousPage")}
              disabled={pageIndex === 0}
              onClick={() => goToPage(popCursor(cursorStack))}
              size="sm"
              variant="outline"
            >
              <ChevronLeftIcon aria-hidden className="h-4 w-4" />
            </Button>
            <Button
              aria-label={t("pagination.nextPage")}
              disabled={nextCursor === null}
              onClick={() => {
                if (nextCursor !== null) {
                  goToPage(pushCursor(cursorStack, nextCursor));
                }
              }}
              size="sm"
              variant="outline"
            >
              <ChevronRightIcon aria-hidden className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
