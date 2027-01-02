import Link from "next/link";
import {
  ReferralBonusBreakdown,
  ReferralBonusNote,
} from "@/components/billing/referral-bonus-breakdown";
import { Skeleton } from "@/components/ui/skeleton";
import { RUB_MINOR_UNITS } from "@/lib/billing/constants";
import { calculateReferralBonus } from "@/lib/billing/referral-bonus";
import { useTranslations } from "@/lib/i18n/translate";
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from "./paywall-buttons";
import { PaywallLegal } from "./paywall-legal";
import { buildOfferTexts } from "./paywall-texts";
import type { PaywallOfferState } from "./use-paywall-data";

const CARD = "flex shrink-0 flex-col gap-3 rounded-[16px] bg-card p-4";

export function PaywallSubtitle({ text }: { text: string }) {
  return (
    <p className="shrink-0 text-balance px-2 text-center text-[15px] text-ink-2 leading-[21px] md:px-0 md:text-left">
      {text}
    </p>
  );
}

/** The price and what it brings. */
export function PaywallOfferCard({
  offerState,
  hasFirstPaymentBonus,
}: {
  offerState: PaywallOfferState;
  hasFirstPaymentBonus: boolean;
}) {
  const t = useTranslations("paywall");

  if (offerState.name === "loading") {
    return <Skeleton className="h-40 shrink-0 rounded-[16px] bg-paper-3" />;
  }
  if (offerState.name === "failed") {
    return (
      <div className={CARD}>
        <p className="font-medium text-[15px] text-ink">
          {t("priceError.title")}
        </p>
        <p className="text-[15px] text-ink-2 leading-[21px]">
          {t("priceError.body")}
        </p>
      </div>
    );
  }
  const { offer } = offerState;
  const texts = buildOfferTexts(offer);

  return (
    <div className={CARD}>
      <div className="flex flex-col gap-1.5">
        <span className="font-medium text-[15px] text-ink leading-5">
          {t("offer.name")}
        </span>
        <p className="flex items-baseline gap-2 whitespace-nowrap text-ink-2 leading-5">
          <span className="font-(family-name:--font-display) font-light text-[48px] text-ink lining-nums tabular-nums leading-none tracking-[-0.035em]">
            {texts.figure}
          </span>
          {t("offer.perRuble", { per: texts.per })}
        </p>
      </div>
      {hasFirstPaymentBonus ? (
        <>
          <ReferralBonusBreakdown
            bonusMinor={calculateReferralBonus(offer.price.amountMinor)}
            currencyCode={offer.price.currencyCode}
            minorUnits={RUB_MINOR_UNITS}
            priceMinor={offer.price.amountMinor}
          />
          <ReferralBonusNote />
        </>
      ) : (
        <p className="text-[15px] text-ink-2 leading-[21px]">
          {t("offer.description", { price: texts.price })}
        </p>
      )}
    </div>
  );
}

export type PaywallOfferActionsProps = {
  offerState: PaywallOfferState;
  isSubmitting: boolean;
  error: string | null;
  /** The smallest top-up as shown, or null when none is offered. */
  topupMin: string | null;
  onSubscribe: () => void;
  onTopup: () => void;
  onReload: () => void;
};

export function PaywallOfferActions({
  offerState,
  isSubmitting,
  error,
  topupMin,
  onSubscribe,
  onTopup,
  onReload,
}: PaywallOfferActionsProps) {
  const t = useTranslations("paywall");

  if (offerState.name === "failed") {
    return (
      <>
        <button className={PRIMARY_BUTTON} onClick={onReload} type="button">
          {t("priceError.retry")}
        </button>
        <Link className={OUTLINE_BUTTON} href="/account">
          {t("priceError.account")}
        </Link>
      </>
    );
  }
  const texts =
    offerState.name === "ready" ? buildOfferTexts(offerState.offer) : null;

  return (
    <>
      {texts && <PaywallLegal texts={texts} />}
      {error && (
        <p className="text-[13px] text-danger-ink leading-[18px]" role="alert">
          {error}
        </p>
      )}
      {texts && (
        <button
          aria-busy={isSubmitting}
          aria-disabled={isSubmitting}
          className={PRIMARY_BUTTON}
          onClick={isSubmitting ? undefined : onSubscribe}
          type="button"
        >
          {isSubmitting
            ? t("offer.opening")
            : t("offer.subscribe", { price: texts.price, per: texts.per })}
        </button>
      )}
      {topupMin && (
        <button
          className={OUTLINE_BUTTON}
          disabled={isSubmitting}
          onClick={onTopup}
          type="button"
        >
          {t("offer.topup", { amount: topupMin })}
        </button>
      )}
    </>
  );
}
