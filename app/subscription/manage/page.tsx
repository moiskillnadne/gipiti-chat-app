import { redirect } from "next/navigation";
import { DEFAULT_CURRENCY_CODE } from "@/lib/billing/constants";
import { formatCurrency } from "@/lib/billing/money";
import { getTranslations } from "@/lib/i18n/translate";
import {
  formatBillingCycle,
  formatRuDate,
  formatRuDateTime,
  formatRuDayMonth,
} from "@/lib/utils/format-billing";
import { auth } from "@/server/modules/auth/next-auth";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import type { BalanceViewState } from "@/server/modules/subscription/subscription-state";
import dash from "../_components/dashboard.module.css";
import { getPriceSuffix, toBillingPeriodKey } from "../_lib/billing-period";
import { isPaidPeriodOver } from "../_lib/cancel-texts";
import { formatMoneyOrDash } from "../_lib/format-money";
import { loadManagePageData } from "../_lib/load-manage-page-data";
import { CancelledBanner } from "./_components/cancelled-banner";
import styles from "./_components/manage.module.css";
import { ManageFooterStrip } from "./_components/manage-footer-strip";
import { ManageHeader } from "./_components/manage-header";
import { ManageTopNav } from "./_components/manage-top-nav";
import type {
  CancelDialogData,
  ResumeDialogData,
} from "./_components/manage-types";
import { PaymentHistoryCard } from "./_components/payment-history-card";
import { PaymentMethodCard } from "./_components/payment-method-card";
import { TariffCard } from "./_components/tariff-card";

/** States of a subscription that has something to manage. */
const MANAGEABLE_STATES: ReadonlySet<string> = new Set([
  "active",
  "cancelled",
  "past_due",
]);

export default async function ManageSubscriptionPage() {
  const session = await auth();

  if (!session?.user) {
    redirect("/login");
  }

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
  const formatBalanceAmount = (amountMinor: number | undefined): string =>
    formatCurrency(amountMinor ?? 0, currencyCode, minorUnits);

  const priceText = formatMoneyOrDash(subscription.price, minorUnits);

  const periodStart = new Date(subscription.currentPeriodStart);
  const periodEnd = new Date(subscription.currentPeriodEnd);
  const periodEndFull = formatRuDate(periodEnd);
  const periodEndShort = formatRuDayMonth(periodEnd);
  const cycleRange = formatBillingCycle(periodStart, periodEnd);

  // The API's next payment (the retry, for a past-due one); the period end
  // when it has none.
  const nextPaymentDate = formatRuDateTime(
    subscription.nextPayment
      ? new Date(subscription.nextPayment.date)
      : periodEnd
  );

  const subAmount = formatBalanceAmount(balance?.subscription.amountMinor);
  // A topup pool at or below zero (API debt) has nothing that "stays".
  const topupMinor = balance?.topup.amountMinor ?? 0;
  const topupAmount = topupMinor > 0 ? formatBalanceAmount(topupMinor) : null;
  const { cardMask } = subscription;

  const cancelData: CancelDialogData = {
    dateFull: periodEndFull,
    dateShort: periodEndShort,
    subAmount,
    topupAmount,
    cardMask,
    isPeriodOver: isPaidPeriodOver({
      state: subscription.state,
      periodEnd,
      now: new Date(),
    }),
  };

  const resumeData: ResumeDialogData = {
    dateFull: periodEndFull,
    priceText,
    cardMask,
  };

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
