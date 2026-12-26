import { useState } from "react";
import { PAYMENT_HISTORY_LIMIT } from "@/app/subscription/_lib/payment-history-limit";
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
      setPayments((shown) => appendPayments(shown, page.items));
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
  };
};
