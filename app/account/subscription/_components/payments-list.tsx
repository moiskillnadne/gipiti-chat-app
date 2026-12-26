"use client";

import type { CardPaymentDto } from "@/client/shared/api/types";
import { useTranslations } from "@/lib/i18n/translate";
import { type PaymentLabels, toPaymentRow } from "../_lib/payment-rows";
import { usePaymentPages } from "./use-payment-pages";

/** A stable callback ref: it runs only when the row appears. */
const focusOnAttach = (node: HTMLLIElement | null): void => {
  node?.focus();
};

export function PaymentsList({
  initialPayments,
  initialCursor,
  minorUnits,
}: {
  initialPayments: CardPaymentDto[];
  initialCursor: string | null;
  minorUnits: number;
}) {
  const t = useTranslations("account.subscription.payments");
  const tErrors = useTranslations("errors");
  const { payments, hasMore, isLoading, errorKey, loadMore, focusRowId } =
    usePaymentPages(initialPayments, initialCursor);
  const labels: PaymentLabels = {
    subscription: t("subscription"),
    topup: t("topup"),
    other: t("other"),
  };
  const now = new Date();
  let buttonText = errorKey ? t("retry") : t("more");
  if (isLoading) {
    buttonText = t("loading");
  }

  return (
    <section aria-label={t("title")} className="flex flex-col gap-2">
      <h2 className="px-4 text-ink-3 text-sm">{t("title")}</h2>
      {payments.length === 0 ? (
        <p className="rounded-[16px] border border-rule bg-card px-4 py-4 text-[15px] text-ink-3">
          {t("empty")}
        </p>
      ) : (
        <div className="overflow-hidden rounded-[16px] border border-rule bg-card">
          <ul data-testid="payments">
            {payments
              .map((payment) =>
                toPaymentRow({ payment, minorUnits, labels, now })
              )
              .map((row) => (
                <li
                  className="group/row -outline-offset-2 pl-4"
                  key={row.id}
                  ref={row.id === focusRowId ? focusOnAttach : undefined}
                  tabIndex={row.id === focusRowId ? -1 : undefined}
                >
                  <div className="flex min-h-14 items-center gap-2.5 border-rule border-b py-2 pr-4 group-last/row:border-b-0">
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="text-base leading-[1.3]">
                        {row.title}
                      </span>
                      <span className="text-[13px] text-ink-3 leading-[1.4]">
                        {row.dateText}
                      </span>
                    </span>
                    <span className="whitespace-nowrap text-[15px] text-ink-3 tabular-nums">
                      {row.amountText}
                    </span>
                  </div>
                </li>
              ))}
          </ul>
          {hasMore && (
            <button
              aria-busy={isLoading}
              className="-outline-offset-2 min-h-13 w-full cursor-pointer border-rule border-t px-4 text-left text-base hover:bg-paper-2"
              onClick={loadMore}
              type="button"
            >
              <span>{buttonText}</span>
            </button>
          )}
        </div>
      )}
      {errorKey && (
        <p className="px-4 text-[13px] text-danger-ink" role="alert">
          {tErrors(errorKey)}
        </p>
      )}
    </section>
  );
}
