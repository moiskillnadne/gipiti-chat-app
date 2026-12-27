import { redirect } from "next/navigation";
import {
  isPaidState,
  resolveBalanceViewState,
} from "@/app/account/_lib/balance-view-state";
import type { PageSearchParams } from "@/app/account/_lib/build-account-address";
import { checkTopupAltPaymentsFlag } from "@/app/account/_lib/check-topup-alt-payments-flag";
import { loadApiCardData } from "@/app/account/_lib/load-api-card-data";
import { loadBalancePageData } from "@/app/account/_lib/load-balance-page-data";
import { redirectToAccount } from "@/app/account/_lib/redirect-to-account";
import styles from "@/components/billing/dashboard.module.css";
import {
  DEFAULT_CURRENCY_CODE,
  EMAIL_CONFIRM_BONUS_MAJOR_UNITS,
  ONBOARDING_QUIZ_BONUS_MAJOR_UNITS,
  WELCOME_GRANT_MAJOR_UNITS,
} from "@/lib/billing/constants";
import { formatMoneyOrDash } from "@/lib/billing/format-money";
import { formatCurrency, majorToMinorUnits } from "@/lib/billing/money";
import { getTranslations } from "@/lib/i18n/translate";
import { ONBOARDING_QUIZ_KEY } from "@/lib/quiz/types";
import { formatRelativeRu, formatRuDateTime } from "@/lib/utils/format-billing";
import { auth } from "@/server/modules/auth/next-auth";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import { getQuizResponse } from "@/server/modules/quiz/queries/get-quiz-response";
import { ApiCard } from "./_components/api-card";
import { BalanceHero } from "./_components/balance-hero";
import { BonusWithheldNotice } from "./_components/bonus-withheld-notice";
import { FreeSideCard } from "./_components/free-side-card";
import { PlanCard } from "./_components/plan-card";
import { QuizRewardBanner } from "./_components/quiz-reward-banner";
import { RewardBanner } from "./_components/reward-banner";
import { StatusBanner } from "./_components/status-banner";
import { SubscriptionHeader } from "./_components/subscription-header";
import { SubscriptionTopNav } from "./_components/subscription-top-nav";
import { TransactionHistoryCard } from "./_components/transaction-history-card";
import { buildPlanCardData } from "./_lib/build-plan-card-data";
import { resolveHeroReset } from "./_lib/resolve-hero-reset";

const DEFAULT_MINOR_UNITS = 2;

export default async function SubscriptionPage({
  searchParams,
}: {
  searchParams: Promise<PageSearchParams>;
}) {
  const session = await auth();

  if (!session?.user) {
    redirect("/login");
  }

  await redirectToAccount("/account", searchParams);

  // The API card and the flag are extras: their loaders never throw, so they
  // cannot break the page.
  const [
    data,
    onboardingQuizResponse,
    apiCardData,
    hasAlternativePaymentMethods,
  ] = await Promise.all([
    loadBalancePageData(),
    getQuizResponse({
      userId: session.user.id,
      quizKey: ONBOARDING_QUIZ_KEY,
    }),
    loadApiCardData(),
    checkTopupAltPaymentsFlag(),
  ]);
  const { balance, subscription, spendHistory, topup, isSignupBonusWithheld } =
    data;
  const canTopUp = topup !== null;

  const t = await getTranslations("auth.subscription.balance");
  const now = new Date();

  const currencyCode = balance?.total.currencyCode ?? DEFAULT_CURRENCY_CODE;
  // The API sends amounts in minor units, not the currency's exponent, so the
  // page still reads it (as it always did) to format them. The top-up minimum
  // is in the currency the widget charges, which may not be the balance's.
  const [minorUnits, topupMinorUnits] = await Promise.all([
    balance ? getMinorUnits(currencyCode) : DEFAULT_MINOR_UNITS,
    topup ? getMinorUnits(topup.min.currencyCode) : DEFAULT_MINOR_UNITS,
  ]);
  const subscriptionAmount = balance?.subscription.amountMinor ?? 0;
  const topupAmount = balance?.topup.amountMinor ?? 0;
  const total = balance?.total.amountMinor ?? 0;

  const state = resolveBalanceViewState(subscription, total);
  const isFree = !isPaidState(state);

  const periodStart = subscription
    ? new Date(subscription.currentPeriodStart)
    : null;
  const periodEnd = subscription
    ? new Date(subscription.currentPeriodEnd)
    : null;
  const pastDueRetryIn =
    state === "past_due" && subscription?.nextPayment
      ? formatRelativeRu(new Date(subscription.nextPayment.date), now)
      : null;
  const heroReset = resolveHeroReset({ state, periodEnd, t });

  const planCardData =
    isFree || !subscription
      ? null
      : buildPlanCardData({ subscription, state, minorUnits, now, t });

  const formatBonus = (majorUnits: number): string =>
    formatCurrency(
      majorToMinorUnits(majorUnits, minorUnits),
      currencyCode,
      minorUnits
    );

  // Reward banner: invites users who have not confirmed their email to do so
  // in exchange for a one-time bonus. Hidden once the email is verified.
  const userEmail = session.user.email ?? null;
  // The withheld notice explains why the email banner promises no bonus, so
  // it shows only while that banner does. A withheld account can never get
  // the quiz bonus, so the quiz must not keep the notice up forever.
  const showWithheldNotice =
    isSignupBonusWithheld && !session.user.emailVerified;
  const showRewardBanner = !session.user.emailVerified && userEmail !== null;

  // Quiz banner: once the email is verified, invite the user to complete the
  // onboarding quiz for a one-time bonus. Mutually exclusive with the email
  // banner; hidden once the quiz is completed.
  // A withheld account is offered no quiz bonus; the email banner stays, in
  // its no-bonus variant, because verification is still required.
  const showQuizBanner =
    !isSignupBonusWithheld &&
    session.user.emailVerified &&
    onboardingQuizResponse === null;

  return (
    <>
      <SubscriptionTopNav state={state} />
      <main className={styles.body}>
        <SubscriptionHeader
          canTopUp={canTopUp}
          pastDueRetryIn={pastDueRetryIn}
          periodEnd={periodEnd}
          periodStart={periodStart}
          state={state}
        />

        <StatusBanner
          cancelledDate={periodEnd ? formatRuDateTime(periodEnd) : null}
          cancelledSubAmount={formatCurrency(
            subscriptionAmount,
            currencyCode,
            minorUnits
          )}
          cancelledTopupAmount={
            topupAmount > 0
              ? formatCurrency(topupAmount, currencyCode, minorUnits)
              : null
          }
          canTopUp={canTopUp}
          pastDueCardMask={subscription?.cardMask ?? null}
          pastDuePrice={formatMoneyOrDash(
            subscription?.price ?? null,
            minorUnits
          )}
          pastDueRetryIn={pastDueRetryIn}
          state={state}
        />

        <div className={styles.grid}>
          <div className={styles.row}>
            <BalanceHero
              currencyCode={currencyCode}
              minorUnits={minorUnits}
              state={state}
              subResetTag={heroReset.tag}
              subResetText={heroReset.text}
              subscriptionAmount={subscriptionAmount}
              topupAmount={topupAmount}
              total={total}
            />

            {planCardData ? (
              <PlanCard
                data={planCardData}
                dimmed={state === "cancelled" || state === "past_due"}
                hasAlternativePaymentMethods={hasAlternativePaymentMethods}
                state={state}
                topupMin={topup?.min ?? null}
                topupMinorUnits={topupMinorUnits}
              />
            ) : (
              <FreeSideCard
                canTopUp={canTopUp}
                hasAlternativePaymentMethods={hasAlternativePaymentMethods}
                state={state}
                topupMin={topup?.min ?? null}
                topupMinorUnits={topupMinorUnits}
                welcomeAmount={
                  isSignupBonusWithheld
                    ? null
                    : formatBonus(WELCOME_GRANT_MAJOR_UNITS)
                }
              />
            )}
          </div>

          {showWithheldNotice ? <BonusWithheldNotice /> : null}

          {showRewardBanner && userEmail ? (
            <RewardBanner
              bonusAmount={
                isSignupBonusWithheld
                  ? null
                  : formatBonus(EMAIL_CONFIRM_BONUS_MAJOR_UNITS)
              }
              email={userEmail}
            />
          ) : null}

          {showQuizBanner ? (
            <QuizRewardBanner
              bonusAmount={formatBonus(ONBOARDING_QUIZ_BONUS_MAJOR_UNITS)}
            />
          ) : null}

          {apiCardData ? (
            <ApiCard
              activeKeyCount={apiCardData.activeKeyCount}
              purchaseProgress={apiCardData.purchaseProgress}
              spentThisMonthText={apiCardData.spentThisMonthText}
            />
          ) : null}

          <TransactionHistoryCard
            chats={spendHistory.items}
            minorUnits={minorUnits}
            recentSpend={spendHistory.recentSpend}
          />

          <div className={styles.footnote}>{t("footnote")}</div>
        </div>
      </main>
    </>
  );
}
