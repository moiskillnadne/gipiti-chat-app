import { getOfferPeriodTextKeys } from "@/app/(auth)/manage-subscription/_lib/offer-period";
import type { PlanOffer } from "@/app/(auth)/manage-subscription/_lib/pick-offered-plan";
import { formatExactMoney } from "@/app/account/_lib/format-exact-money";
import { RUB_MINOR_UNITS } from "@/lib/billing/constants";
import { formatCurrency, minorToMajorUnits } from "@/lib/billing/money";
import { useTranslations } from "@/lib/i18n/translate";
import type { PaywallHeadingKind } from "./paywall-rules";

/** A subscription is charged, and a balance shown here, in rubles. */
export const formatRubPrice = (amountMinor: number): string =>
  formatCurrency(amountMinor, "RUB", RUB_MINOR_UNITS);

/** A balance, with both kopeck digits. */
export const formatRubBalance = (amountMinor: number): string =>
  formatExactMoney(amountMinor, "RUB", RUB_MINOR_UNITS);

export type OfferTexts = {
  /** "999 ₽" */
  price: string;
  /** "999", for the big figure. */
  figure: string;
  /** "в месяц" */
  per: string;
  /** "Каждый месяц с карты спишется 999 ₽. …" */
  charge: string;
  carryOver: string;
};

/**
 * What the window says about the offered plan. Every word of the period
 * follows the plan: a tester is offered a short one.
 */
export const buildOfferTexts = (offer: PlanOffer): OfferTexts => {
  const t = useTranslations("paywall.period");
  const periodKey = getOfferPeriodTextKeys(offer).per;
  const price = formatRubPrice(offer.price.amountMinor);

  return {
    price,
    figure: new Intl.NumberFormat("ru-RU", {
      maximumFractionDigits: RUB_MINOR_UNITS,
    }).format(minorToMajorUnits(offer.price.amountMinor, RUB_MINOR_UNITS)),
    per: t(`${periodKey}.per`),
    charge: t(`${periodKey}.charge`, { price }),
    carryOver: t(`${periodKey}.carryOver`),
  };
};

export type PaywallHeading = { title: string; subtitle: string | null };

export const buildHeading = ({
  kind,
  percent,
  totalMinor,
  hasQuestion,
}: {
  kind: PaywallHeadingKind;
  percent: number;
  totalMinor: number;
  /** A question of the user waits in the chat for an answer. */
  hasQuestion: boolean;
}): PaywallHeading => {
  const t = useTranslations("paywall.heading");
  const amount = formatRubBalance(Math.max(0, totalMinor));

  if (kind === "over") {
    return {
      title: t("over.title"),
      subtitle: hasQuestion ? t("over.subtitle") : null,
    };
  }

  return {
    title: t(`${kind}.title`, { percent, amount }),
    subtitle: t(`${kind}.subtitle`, { amount }),
  };
};
