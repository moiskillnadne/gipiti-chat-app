import { useState } from "react";
import { PAYMENT_HISTORY_LIMIT } from "@/app/account/subscription/_lib/payment-history-limit";
import {
  type ApiErrorMessageKey,
  getApiErrorMessageKey,
} from "@/client/shared/api/errors";
import { api } from "@/client/shared/api/orpc-client";
import type { CardPaymentDto } from "@/client/shared/api/types";
import { clientLog } from "@/lib/client-logger";
import { appendPayments } from "../_lib/payment-rows";

type PaymentPages = {
  payments: CardPaymentDto[];
  hasMore: boolean;
  isLoading: boolean;
  errorKey: ApiErrorMessageKey | null;
  loadMore: () => Promise<void>;
  /** The first row of the last page: it takes the focus the button had. */
  focusRowId: string | null;
};

/** The first page comes from the server; further ones are read by cursor. */
export const usePaymentPages = (
  initialPayments: CardPaymentDto[],
  initialCursor: string | null
): PaymentPages => {
  const [payments, setPayments] = useState(initialPayments);
  const [cursor, setCursor] = useState(initialCursor);
  const [isLoading, setIsLoading] = useState(false);
  const [errorKey, setErrorKey] = useState<ApiErrorMessageKey | null>(null);
  const [focusRowId, setFocusRowId] = useState<string | null>(null);

  const loadMore = async (): Promise<void> => {
    if (cursor === null || isLoading) {
      return;
    }
    setIsLoading(true);
    setErrorKey(null);
    try {
      const page = await api.me.billing.payments.list({
        limit: PAYMENT_HISTORY_LIMIT,
        cursor,
      });
      const appended = appendPayments(payments, page.items);
      // The button goes away with the last page.
      if (page.nextCursor === null) {
        setFocusRowId(appended[payments.length]?.id ?? null);
      }
      setPayments(appended);
      setCursor(page.nextCursor);
    } catch (error) {
      clientLog.error("Could not load more payments", {
        message: error instanceof Error ? error.message : undefined,
      });
      setErrorKey(getApiErrorMessageKey(error));
    } finally {
      setIsLoading(false);
    }
  };

  return {
    payments,
    hasMore: cursor !== null,
    isLoading,
    errorKey,
    loadMore,
    focusRowId,
  };
};
