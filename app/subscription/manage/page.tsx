import { redirect } from "next/navigation";
import styles from "@/app/account/_components/manage.module.css";
import type { PageSearchParams } from "@/app/account/_lib/build-account-address";
import { redirectToAccount } from "@/app/account/_lib/redirect-to-account";
import {
  getPriceSuffix,
  toBillingPeriodKey,
} from "@/app/account/subscription/_lib/billing-period";
import { buildManageDialogData } from "@/app/account/subscription/_lib/build-manage-dialog-data";
import { loadManagePageData } from "@/app/account/subscription/_lib/load-manage-page-data";
import dash from "@/components/billing/dashboard.module.css";
import { DEFAULT_CURRENCY_CODE } from "@/lib/billing/constants";
import { formatMoneyOrDash } from "@/lib/billing/format-money";
import { formatCurrency } from "@/lib/billing/money";
import { getTranslations } from "@/lib/i18n/translate";
import {
  formatBillingCycle,
  formatRuDate,
  formatRuDateTime,
} from "@/lib/utils/format-billing";
import { auth } from "@/server/modules/auth/next-auth";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import type { BalanceViewState } from "@/server/modules/subscription/subscription-state";
import { CancelledBanner } from "./_components/cancelled-banner";
import { ManageFooterStrip } from "./_components/manage-footer-strip";
import { ManageHeader } from "./_components/manage-header";
import { ManageTopNav } from "./_components/manage-top-nav";
import { PaymentHistoryCard } from "./_components/payment-history-card";
import { PaymentMethodCard } from "./_components/payment-method-card";
import { TariffCard } from "./_components/tariff-card";

/** States of a subscription that has something to manage. */
const MANAGEABLE_STATES: ReadonlySet<string> = new Set([
  "active",
  "cancelled",
  "past_due",
]);

export default async function ManageSubscriptionPage({
  searchParams,
}: {
  searchParams: Promise<PageSearchParams>;
}) {
  const session = await auth();

  if (!session?.user) {
    redirect("/login");
  }

  await redirectToAccount("/account/subscription", searchParams);

  const { subscription, balance, payments } = await loadManagePageData();

  // Nothing to manage: free users, terminal rows, and cancelled subscriptions
  // whose access window already ended go back to the balance dashboard.
  if (!(subscription && MANAGEABLE_STATES.has(subscription.state))) {
    redirect("/subscription");
  }

  const t = await getTranslations("auth.subscription.manage");
  const isCancelled = subscription.state === "cancelled";
  const pillState = subscription.state as BalanceViewState;
  const periodKey = toBillingPeriodKey(subscription.billingPeriod);
  const displayName = subscription.displayName ?? "";

  const currencyCode =
    balance?.total.currencyCode ??
    subscription.price?.currencyCode ??
    DEFAULT_CURRENCY_CODE;
  const minorUnits = await getMinorUnits(currencyCode);

  const priceText = formatMoneyOrDash(subscription.price, minorUnits);

  const periodStart = new Date(subscription.currentPeriodStart);
  const periodEnd = new Date(subscription.currentPeriodEnd);
  const periodEndFull = formatRuDate(periodEnd);
  const cycleRange = formatBillingCycle(periodStart, periodEnd);

  // The API's next payment (the retry, for a past-due one); the period end
  // when it has none.
  const nextPaymentDate = formatRuDateTime(
    subscription.nextPayment
      ? new Date(subscription.nextPayment.date)
      : periodEnd
  );

  const { cardMask } = subscription;
  const { cancelData, resumeData } = buildManageDialogData({
    subscription,
    balance,
    priceText,
    formatAmount: (amountMinor) =>
      formatCurrency(amountMinor, currencyCode, minorUnits),
    now: new Date(),
  });
  const { subAmount, topupAmount } = cancelData;

  return (
    <>
      <ManageTopNav state={pillState} />
      <main className={dash.body}>
        <ManageHeader
          accessUntil={periodEndFull}
          cycleRange={cycleRange}
          isCancelled={isCancelled}
        />

        {isCancelled && (
          <CancelledBanner
            dateFull={formatRuDateTime(periodEnd)}
            resumeData={resumeData}
            subAmount={subAmount}
            topupAmount={topupAmount}
          />
        )}

        <div className={dash.grid}>
          <TariffCard
            displayName={displayName}
            grantText={priceText}
            periodKey={periodKey}
            priceText={`${priceText}${getPriceSuffix(periodKey)}`}
          />

          <div className={styles.cardsRow}>
            <PaymentMethodCard
              cardMask={cardMask}
              isCancelled={isCancelled}
              nextPaymentDate={nextPaymentDate}
              priceText={priceText}
            />
            <PaymentHistoryCard
              cardMask={cardMask}
              minorUnits={minorUnits}
              payments={payments}
              planDisplayName={displayName}
            />
          </div>

          <ManageFooterStrip
            cancelData={cancelData}
            dateFull={periodEndFull}
            isCancelled={isCancelled}
            resumeData={resumeData}
          />

          <div className={dash.footnote}>{t("footnote")}</div>
        </div>
      </main>
    </>
  );
}
