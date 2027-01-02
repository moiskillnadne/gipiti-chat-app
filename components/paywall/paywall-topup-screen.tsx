import type { TopupAmount } from "@/app/account/_components/use-topup-amount";
import {
  RUB_MINOR_UNITS,
  TOPUP_MAX_MAJOR_UNITS,
  TOPUP_PRESETS_MAJOR_UNITS,
} from "@/lib/billing/constants";
import { majorToMinorUnits } from "@/lib/billing/money";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";
import { PRIMARY_BUTTON } from "./paywall-buttons";
import { LegalLink } from "./paywall-legal";
import { PaywallSubtitle } from "./paywall-offer-screen";
import { formatRubPrice } from "./paywall-texts";

const formatMajor = (amountMajor: number): string =>
  formatRubPrice(majorToMinorUnits(amountMajor, RUB_MINOR_UNITS));

/** The choice of a one-time top-up's amount. */
export function PaywallTopupFields({
  amount,
  minAmountMajor,
  bonusMinor,
}: {
  amount: TopupAmount;
  minAmountMajor: number;
  /** The invited friend's bonus for this amount; 0 shows none. */
  bonusMinor: number;
}) {
  const t = useTranslations("paywall.topup");
  const tBonus = useTranslations("referralBonus");
  const errorMessage =
    amount.error === "min"
      ? t("errorMin", { amount: formatMajor(minAmountMajor) })
      : amount.error === "max"
        ? t("errorMax", { amount: formatMajor(TOPUP_MAX_MAJOR_UNITS) })
        : null;

  return (
    <>
      <PaywallSubtitle
        text={t("subtitle", { amount: formatMajor(minAmountMajor) })}
      />
      <div className="grid shrink-0 grid-cols-2 gap-2">
        {TOPUP_PRESETS_MAJOR_UNITS.map((preset) => (
          <button
            aria-pressed={amount.value === preset}
            className={cn(
              "h-12 whitespace-nowrap rounded-[12px] border bg-card text-[16px] tabular-nums",
              amount.value === preset
                ? "border-ink shadow-[inset_0_0_0_1px_var(--ink)]"
                : "border-rule"
            )}
            key={preset}
            onClick={() => amount.set(preset)}
            type="button"
          >
            {formatMajor(preset)}
          </button>
        ))}
      </div>
      <label className="flex shrink-0 flex-col gap-1.5 text-[14px] text-ink-2">
        {t("customLabel")}
        <span
          className={cn(
            "flex h-12 items-center gap-2 rounded-[12px] border bg-card px-3.5",
            amount.error ? "border-danger" : "border-rule"
          )}
        >
          <input
            aria-invalid={amount.error !== null}
            className="ym-disable-keys min-w-0 flex-1 bg-transparent text-[16px] text-ink tabular-nums outline-none"
            inputMode="numeric"
            onChange={(event) => amount.set(event.target.value)}
            placeholder={t("placeholder")}
            type="text"
            value={amount.display}
          />
          <small className="shrink-0 text-[13px] text-ink-3">
            {t("hint", {
              min: minAmountMajor.toLocaleString("ru-RU"),
              max: TOPUP_MAX_MAJOR_UNITS.toLocaleString("ru-RU"),
            })}
          </small>
        </span>
        {errorMessage && (
          <span className="text-[13px] text-danger-ink" role="alert">
            {errorMessage}
          </span>
        )}
      </label>
      {bonusMinor > 0 && (
        <p className="flex shrink-0 justify-between gap-3 text-[15px] text-ink">
          <span>{tBonus("bonus")}</span>
          <span className="text-success-ink tabular-nums">
            +{formatRubPrice(bonusMinor)}
          </span>
        </p>
      )}
      <p className="shrink-0 text-[14px] text-ink-2 leading-5">{t("terms")}</p>
      <p className="shrink-0 text-[13px] text-ink-3 leading-[18px]">
        {t("window")} <LegalLink href="/legal/offer" label={t("offer")} />,{" "}
        <LegalLink href="/legal/privacy" label={t("privacy")} />,{" "}
        <LegalLink href="/legal/requisites" label={t("requisites")} />.
      </p>
    </>
  );
}

export function PaywallTopupActions({
  amount,
  isSubmitting,
  error,
  onSubmit,
}: {
  amount: TopupAmount;
  isSubmitting: boolean;
  error: string | null;
  onSubmit: () => void;
}) {
  const t = useTranslations("paywall");
  const label = amount.isValid
    ? t("topup.submit", { amount: formatMajor(amount.value) })
    : t("topup.submitEmpty");

  return (
    <>
      {error && (
        <p className="text-[13px] text-danger-ink leading-[18px]" role="alert">
          {error}
        </p>
      )}
      <button
        aria-busy={isSubmitting}
        className={PRIMARY_BUTTON}
        disabled={!amount.isValid || isSubmitting}
        onClick={onSubmit}
        type="button"
      >
        {isSubmitting ? t("offer.opening") : label}
      </button>
    </>
  );
}
