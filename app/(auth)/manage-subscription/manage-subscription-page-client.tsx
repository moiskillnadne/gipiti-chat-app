"use client";

import Link from "next/link";
import { Suspense } from "react";
import { Loader } from "@/components/elements/loader";
import { PaymentLoadingOverlay } from "@/components/payment-loading-overlay";
import {
  currencySymbol,
  formatCurrency,
  splitMoney,
} from "@/lib/billing/money";
import { useTranslations } from "@/lib/i18n/translate";
import { getOfferPeriodTextKeys } from "./_lib/offer-period";
import type { PlanOffer } from "./_lib/pick-offered-plan";
import { FAQ } from "./components/faq";
import { PlanCardFull, type PlanFeature } from "./components/plan-card-full";
import { TrustRow } from "./components/trust-row";
import { usePayment } from "./hooks/use-payment";

type ManageSubscriptionPageClientProps = {
  /** The plan to offer, from `GET /plans`; null when none can be bought. */
  offer: PlanOffer | null;
  minorUnits: number;
  /** The invited friend's bonus for the plan; 0 when none is due. */
  bonusMinor: number;
  /** Whether the widget may offer SBP and T-Pay beside cards. */
  hasAlternativePaymentMethods: boolean;
};

/** "999" for 99900 minor units, "999,50" for 99950. */
function formatPriceAmount(amountMinor: number, minorUnits: number): string {
  const { whole, frac } = splitMoney(amountMinor, minorUnits);

  return Number(frac) > 0 ? `${whole},${frac}` : whole;
}

function SupportLink({ text, linkText }: { text: string; linkText: string }) {
  return (
    <p className="fixed right-4 bottom-4 z-50 text-ink-3 text-xs">
      {text}{" "}
      <Link className="hover:underline" href="/legal/support">
        {linkText}
      </Link>
    </p>
  );
}

export function ManageSubscriptionPageClient(
  props: ManageSubscriptionPageClientProps
) {
  return (
    <Suspense fallback={<ManageSubscriptionFallback />}>
      <ManageSubscriptionContent {...props} />
    </Suspense>
  );
}

function ManageSubscriptionFallback() {
  return (
    <div className="flex min-h-dvh w-full items-center justify-center bg-paper">
      <Loader />
    </div>
  );
}

function ManageSubscriptionContent({
  offer,
  minorUnits,
  bonusMinor,
  hasAlternativePaymentMethods,
}: ManageSubscriptionPageClientProps) {
  const t = useTranslations("auth.subscription");
  const tPlans = useTranslations("auth.subscription.plansPage");
  const tLegal = useTranslations("legal");
  const tSupport = useTranslations("legal.support");

  const { state, subscribe, recheck, reset } = usePayment({
    source: "purchase_page",
    hasAlternativePaymentMethods,
    successRedirectUrl: "/account",
    // Failures stay on screen in the overlay.
    hasFailureToasts: false,
    isCancelDeclined: false,
  });

  const periodKeys = offer ? getOfferPeriodTextKeys(offer) : null;
  const priceText = offer
    ? formatCurrency(
        offer.price.amountMinor,
        offer.price.currencyCode,
        minorUnits
      )
    : "";

  const features: PlanFeature[] = [
    {
      label: tPlans("features.balanceLabel", {
        amount: priceText,
        period: periodKeys ? tPlans(periodKeys.each) : "",
      }),
      sub: tPlans("features.balanceSub"),
    },
    { label: tPlans("features.paygLabel"), sub: tPlans("features.paygSub") },
    {
      label: tPlans("features.searchLabel"),
      sub: tPlans("features.searchSub"),
    },
    { label: tPlans("features.mediaLabel"), sub: tPlans("features.mediaSub") },
    {
      label: tPlans("features.documentsLabel"),
      sub: tPlans("features.documentsSub"),
    },
    { label: tPlans("features.topupLabel"), sub: tPlans("features.topupSub") },
  ];

  return (
    <div className="min-h-dvh w-full bg-paper">
      <div className="mx-auto w-full max-w-[1080px] px-6 pb-16">
        {/* Hero */}
        <header className="px-2 pt-16 pb-12 text-center">
          <h1 className="font-medium text-[40px] text-ink leading-[1.02] tracking-[-0.035em] sm:text-[54px]">
            {tPlans("heroTitleLine1")}
            <br />
            <em className="text-citrus-ink not-italic">
              {tPlans("heroTitleLine2")}
            </em>
          </h1>
          <p className="mx-auto mt-[22px] max-w-[52ch] text-[17px] text-ink-2 leading-[1.55]">
            {tPlans("heroSubtitle")}
          </p>
        </header>

        {/* Plan card */}
        {offer && periodKeys ? (
          <PlanCardFull
            ctaLabel={tPlans("buy")}
            currency={currencySymbol(offer.price.currencyCode)}
            description={tPlans("cardDescription", {
              amount: priceText,
              period: tPlans(periodKeys.each),
            })}
            features={features}
            isLoading={state.isLoading}
            loadingLabel={t("subscribing")}
            name={offer.displayName}
            onSubscribe={() => subscribe(offer.code)}
            period={tPlans(periodKeys.per)}
            priceAmount={formatPriceAmount(offer.price.amountMinor, minorUnits)}
            referralBonus={
              bonusMinor > 0
                ? {
                    priceMinor: offer.price.amountMinor,
                    bonusMinor,
                    currencyCode: offer.price.currencyCode,
                    minorUnits,
                  }
                : null
            }
            whatsIncludedLabel={tPlans("whatsIncluded")}
          />
        ) : (
          <p className="mx-auto max-w-[52ch] py-8 text-center text-ink-2">
            {tPlans("unavailable")}
          </p>
        )}

        {/* Trust */}
        <div className="mt-12">
          <TrustRow />
        </div>

        {/* FAQ */}
        <div className="mt-20">
          <FAQ />
        </div>

        {/* Footer */}
        <footer className="mt-12 border-rule border-t pt-9">
          <div className="flex flex-wrap justify-center gap-x-7 gap-y-2">
            <Link
              className="text-[13px] text-ink-3 hover:text-ink"
              href="/legal/offer"
              target="_blank"
            >
              {tLegal("offer.linkText")}
            </Link>
            <Link
              className="text-[13px] text-ink-3 hover:text-ink"
              href="/legal/privacy"
              target="_blank"
            >
              {tLegal("privacy.linkText")}
            </Link>
            <Link
              className="text-[13px] text-ink-3 hover:text-ink"
              href="/legal/requisites"
              target="_blank"
            >
              {tLegal("requisites.linkText")}
            </Link>
          </div>
        </footer>
      </div>

      <SupportLink
        linkText={tSupport("linkText")}
        text={tSupport("needHelp")}
      />

      <PaymentLoadingOverlay
        error={state.error}
        hasRechecked={state.hasRechecked}
        isChecking={state.isChecking}
        isCreateFailed={state.phase === "create_failed"}
        isOpen={
          state.isLoading ||
          state.phase === "unconfirmed" ||
          state.phase === "declined" ||
          state.phase === "create_failed"
        }
        onClose={reset}
        onRecheck={recheck}
        onRetry={reset}
        status={state.status}
      />
    </div>
  );
}
