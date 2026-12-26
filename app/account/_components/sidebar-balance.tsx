"use client";

import type { User } from "next-auth";

import { useBillingBalance } from "@/hooks/use-billing-balance";
import { useRereadBalanceOnReturn } from "@/hooks/use-reread-balance-on-return";
import { useTranslations } from "@/lib/i18n/translate";
import { formatExactMoney } from "../_lib/format-exact-money";

// No endpoint gives a client the currency's exponent (as elsewhere on the web).
const MINOR_UNITS = 2;

const LINE_CLASS = "block h-5 text-[14px] text-ink-3 tabular-nums leading-5";

/**
 * The balance under the email. It shares the composer banner's SWR key, so a
 * turn that revalidates the key updates it and one request serves both.
 * The banner reads the same cache, so it gets what this one re-reads.
 */
export function SidebarBalance({ user }: { user: User }) {
  const t = useTranslations("common.navigation");
  // A top-up made in another tab shows when the user comes back.
  useRereadBalanceOnReturn();
  const { data, error } = useBillingBalance({
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    shouldRetryOnError: false,
  });
  const total = data?.balance?.total;

  if (total) {
    return (
      <span className={LINE_CLASS} data-testid="sidebar-balance">
        <span className="sr-only">{t("balance")} </span>
        {formatExactMoney(total.amountMinor, total.currencyCode, MINOR_UNITS)}
      </span>
    );
  }

  if (!(data || error)) {
    return (
      <span aria-hidden className="flex h-5 items-center">
        <span className="h-3 w-20 animate-pulse rounded-sm bg-paper-3" />
      </span>
    );
  }

  // No amount to show: the plan says less than a wrong number would.
  const planKey = user.hasActiveSubscription
    ? "planPro"
    : user.isTester
      ? "planTester"
      : "planFree";

  return <span className={`${LINE_CLASS} truncate`}>{t(planKey)}</span>;
}
