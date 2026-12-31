"use client";

import { useId } from "react";

import type { MoneyDto } from "@/client/shared/api/types";
import { useTranslations } from "@/lib/i18n/translate";
import { formatExactMoney } from "../../_lib/format-exact-money";

/** What is lost and what stays; with money to lose, a tick to say so. */
export function DeleteAccountWarning({
  forfeit,
  minorUnits,
  isConfirmed,
  errorKey,
  onConfirmedChange,
}: {
  forfeit: MoneyDto | null;
  minorUnits: number;
  isConfirmed: boolean;
  errorKey: string | undefined;
  onConfirmedChange: (isConfirmed: boolean) => void;
}) {
  const t = useTranslations("account.security.deletion");
  const tRoot = useTranslations();
  const inputId = useId();
  const errorId = useId();
  const amount = forfeit
    ? formatExactMoney(forfeit.amountMinor, forfeit.currencyCode, minorUnits)
    : null;

  return (
    <>
      <p className="text-[15px] text-ink-2">{t("deleted")}</p>
      <p className="text-[15px] text-ink-2">{t("kept")}</p>
      {amount && (
        <div className="flex flex-col gap-1 rounded-[16px] bg-danger-soft p-4 text-danger-ink">
          <p className="font-medium text-[15px]">{t("forfeit", { amount })}</p>
          <p className="text-sm">{t("spendFirst")}</p>
          <label
            className="mt-1 flex min-h-11 cursor-pointer items-center gap-3 text-[15px] text-ink"
            htmlFor={inputId}
          >
            <input
              aria-describedby={errorKey ? errorId : undefined}
              aria-invalid={errorKey ? true : undefined}
              checked={isConfirmed}
              className="m-0 size-5 shrink-0 accent-ink"
              id={inputId}
              name="confirm"
              onChange={(event) => onConfirmedChange(event.target.checked)}
              type="checkbox"
            />
            {t("confirm", { amount })}
          </label>
          {errorKey && (
            <p className="text-sm" id={errorId} role="alert">
              {tRoot(errorKey)}
            </p>
          )}
        </div>
      )}
    </>
  );
}
