import { formatCurrency } from "@/lib/billing/money";
import { useTranslations } from "@/lib/i18n/translate";

export type ReferralBonusBreakdownProps = {
  priceMinor: number;
  bonusMinor: number;
  currencyCode: string;
  minorUnits: number;
};

/** What a subscription costs, the invited friend's bonus and what arrives. */
export function ReferralBonusBreakdown({
  priceMinor,
  bonusMinor,
  currencyCode,
  minorUnits,
}: ReferralBonusBreakdownProps) {
  const t = useTranslations("referralBonus");
  const format = (amountMinor: number): string =>
    formatCurrency(amountMinor, currencyCode, minorUnits);

  return (
    <dl
      className="flex flex-col gap-2 text-[15px] tabular-nums"
      data-testid="referral-breakdown"
    >
      <div className="flex justify-between gap-3">
        <dt>{t("subscriptionPayment")}</dt>
        <dd>{format(priceMinor)}</dd>
      </div>
      <div className="flex justify-between gap-3 font-medium">
        <dt>{t("bonus")}</dt>
        <dd className="text-success-ink">+{format(bonusMinor)}</dd>
      </div>
      <div className="flex justify-between gap-3 font-medium">
        <dt>{t("total")}</dt>
        <dd>{format(priceMinor + bonusMinor)}</dd>
      </div>
    </dl>
  );
}

/** Goes under the button the breakdown leads to. */
export function ReferralBonusNote() {
  const t = useTranslations("referralBonus");

  return (
    <p className="text-ink-3 text-sm leading-normal">{t("subscriptionNote")}</p>
  );
}
