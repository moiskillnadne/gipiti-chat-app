import { Clock, CreditCard, Gift, type LucideIcon } from "lucide-react";
import {
  REFERRAL_BONUS_MAX_MAJOR_UNITS,
  REFERRAL_BONUS_PERCENT,
  REFERRAL_MIN_PAYMENT_MAJOR_UNITS,
  RUB_MINOR_UNITS,
} from "@/lib/billing/constants";
import { formatCurrency, majorToMinorUnits } from "@/lib/billing/money";
import { calculateReferralBonus } from "@/lib/billing/referral-bonus";
import { useTranslations } from "@/lib/i18n/translate";
import {
  NEW_USER_BONUS_RUB,
  SUBSCRIPTION_PRICE_RUB,
} from "@/lib/marketing/landing-content";

const formatRubles = (amountMinor: number): string =>
  formatCurrency(amountMinor, "RUB", RUB_MINOR_UNITS);

const toMinor = (amountMajor: number): number =>
  majorToMinorUnits(amountMajor, RUB_MINOR_UNITS);

type OfferLine = { icon: LucideIcon; title: string; note: string };

/** What a new friend gets, with the numbers the server credits. */
export function InviteOffer() {
  const t = useTranslations("inviteLanding");
  const paidMinor = toMinor(SUBSCRIPTION_PRICE_RUB);
  const lines: OfferLine[] = [
    {
      icon: Gift,
      title: t("start.title", {
        amount: formatRubles(toMinor(NEW_USER_BONUS_RUB)),
      }),
      note: t("start.note"),
    },
    {
      icon: CreditCard,
      title: t("firstPayment.title", { percent: REFERRAL_BONUS_PERCENT }),
      note: t("firstPayment.note", {
        min: formatRubles(toMinor(REFERRAL_MIN_PAYMENT_MAJOR_UNITS)),
        max: formatRubles(toMinor(REFERRAL_BONUS_MAX_MAJOR_UNITS)),
      }),
    },
    {
      icon: Clock,
      title: t("instant.title"),
      note: t("instant.note", {
        paid: formatRubles(paidMinor),
        total: formatRubles(paidMinor + calculateReferralBonus(paidMinor)),
      }),
    },
  ];

  return (
    <ul className="overflow-hidden rounded-[16px] border border-rule bg-card">
      {lines.map(({ icon: Icon, title, note }) => (
        <li
          className="flex items-center gap-3.5 pl-4 [&:last-child>div]:border-b-0"
          key={title}
        >
          <Icon aria-hidden className="size-5 shrink-0 text-ink-2" />
          <div className="flex min-h-14 min-w-0 flex-1 flex-col justify-center gap-0.5 border-rule border-b py-2 pr-4">
            <span className="text-base leading-[1.3]">{title}</span>
            <span className="text-[13px] text-ink-3 leading-[1.4]">{note}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}
