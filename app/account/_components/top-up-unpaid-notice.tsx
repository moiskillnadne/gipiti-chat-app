import { useTranslations } from "@/lib/i18n/translate";
import { buildActionClass } from "./access-links";
import { HomeNotice } from "./home-notice";
import { formatRubMajor } from "./use-topup-amount";

type TopUpUnpaidNoticeProps = {
  /** What the user typed, in MAJOR units. */
  amountMajor: number;
  /** «Повторить» is asking about the payment. */
  isChecking: boolean;
  onRetry: () => void;
  onHide: () => void;
};

/** A top-up the page never heard back about and the server has not credited. */
export function TopUpUnpaidNotice({
  amountMajor,
  isChecking,
  onRetry,
  onHide,
}: TopUpUnpaidNoticeProps) {
  const t = useTranslations("auth.subscription.balance.topup");

  return (
    <HomeNotice
      body={t("unpaid.body")}
      title={t("unpaid.title", { amount: formatRubMajor(amountMajor) })}
      tone="neutral"
    >
      <div className="mt-2 flex flex-wrap gap-2">
        <button
          // Not `disabled`: the focus stays on it while it works.
          aria-disabled={isChecking}
          className={buildActionClass(false)}
          onClick={onRetry}
          type="button"
        >
          {isChecking ? t("unconfirmed.checking") : t("unpaid.retry")}
        </button>
        <button
          className={buildActionClass(false)}
          onClick={onHide}
          type="button"
        >
          {t("unpaid.hide")}
        </button>
      </div>
    </HomeNotice>
  );
}
