import { getOfferPeriodTextKeys } from "@/app/(auth)/manage-subscription/_lib/offer-period";
import { messages } from "@/lib/i18n/dictionary";
import { createTranslator } from "@/lib/i18n/format";

const translatePlans = createTranslator(
  messages,
  "auth.subscription.plansPage"
);

/** «в месяц». The subscription does not say how many periods one charge is. */
export const periodText = (billingPeriod: string): string =>
  translatePlans(
    getOfferPeriodTextKeys({ billingPeriod, billingPeriodCount: 1 }).per
  );
