import type { MoneyDto } from "@/client/shared/api/types";
import { currencySymbol, splitMoney } from "@/lib/billing/money";
import { useTranslations } from "@/lib/i18n/translate";
import { MoneyFigure } from "../../_components/money-figure";

function TotalTile({ label, money }: { label: string; money: MoneyDto }) {
  const { sign, whole, frac } = splitMoney(money.amountMinor);

  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-[16px] border border-rule bg-card p-4">
      <p className="text-ink-3 text-sm">{label}</p>
      <MoneyFigure
        frac={Number(frac) > 0 ? frac : ""}
        sign={sign}
        size="tile"
        symbol={currencySymbol(money.currencyCode)}
        whole={whole}
      />
    </div>
  );
}

export function InviteTotals({
  earned,
  pending,
  holdDays,
}: {
  earned: MoneyDto;
  pending: MoneyDto;
  holdDays: number;
}) {
  const t = useTranslations("account.invite");

  // Two zeroes say nothing.
  if (earned.amountMinor === 0 && pending.amountMinor === 0) {
    return null;
  }

  return (
    <div className="grid grid-cols-2 gap-4" data-testid="referral-totals">
      <TotalTile label={t("earned")} money={earned} />
      <TotalTile label={t("pending", { days: holdDays })} money={pending} />
    </div>
  );
}
