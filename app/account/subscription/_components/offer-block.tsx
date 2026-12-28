import Link from "next/link";
import { loadPurchasePageData } from "@/app/(auth)/manage-subscription/_lib/load-purchase-page-data";
import { getOfferPeriodTextKeys } from "@/app/(auth)/manage-subscription/_lib/offer-period";
import {
  ReferralBonusBreakdown,
  ReferralBonusNote,
} from "@/components/billing/referral-bonus-breakdown";
import { getTranslations } from "@/lib/i18n/translate";
import { formatExactMoney } from "../../_lib/format-exact-money";
import {
  canBalanceBuyPlan,
  pickBuyableOffer,
} from "../_lib/pick-buyable-offer";

const PURCHASE_HREF = "/manage-subscription";

/** What a subscription gives, its price and the way to buy it. */
export async function OfferBlock({ currencyCode }: { currencyCode: string }) {
  const t = await getTranslations("account.subscription.offer");
  const tPlans = await getTranslations("auth.subscription.plansPage");
  const {
    offer: planOffer,
    minorUnits,
    bonusMinor,
  } = await loadPurchasePageData();
  const offer = pickBuyableOffer(planOffer, currencyCode);

  if (!offer) {
    return (
      <section className="flex flex-col gap-1.5 px-1">
        <h2 className="font-light text-[26px] leading-tight tracking-[-0.02em]">
          {t("title")}
        </h2>
        <p className="text-[15px] text-ink-3 leading-normal">
          {canBalanceBuyPlan(currencyCode)
            ? tPlans("unavailable")
            : t("otherCurrency")}
        </p>
      </section>
    );
  }

  const amount = formatExactMoney(
    offer.price.amountMinor,
    offer.price.currencyCode,
    minorUnits
  );
  const periodKeys = getOfferPeriodTextKeys(offer);

  return (
    <section className="flex flex-col gap-4 px-1">
      <div className="flex flex-col gap-1.5">
        <h2 className="font-light text-[26px] leading-tight tracking-[-0.02em]">
          {t("title")}
        </h2>
        <p className="text-[15px] text-ink-3 leading-normal">
          {tPlans("cardDescription", {
            amount,
            period: tPlans(periodKeys.each),
          })}
        </p>
        <p className="font-medium text-[17px] tabular-nums">
          {t("price", { price: amount, period: tPlans(periodKeys.per) })}
        </p>
      </div>
      {bonusMinor > 0 && (
        <ReferralBonusBreakdown
          bonusMinor={bonusMinor}
          currencyCode={offer.price.currencyCode}
          minorUnits={minorUnits}
          priceMinor={offer.price.amountMinor}
        />
      )}
      <Link
        className="flex h-12 items-center justify-center rounded-[12px] bg-ink font-medium text-[15px] text-paper hover:bg-ink-2"
        href={PURCHASE_HREF}
      >
        {t("action")}
      </Link>
      {bonusMinor > 0 && <ReferralBonusNote />}
    </section>
  );
}
