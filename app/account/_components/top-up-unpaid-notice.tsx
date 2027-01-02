import { useTranslations } from "@/lib/i18n/translate";
import { buildActionClass } from "./access-links";
import { HomeNotice } from "./home-notice";
import { formatRubMajor } from "./use-topup-amount";

type TopUpUnpaidNoticeProps = {
  /** What the user typed, in MAJOR units. */
  amountMajor: number;
  onRetry: () => void;
  onHide: () => void;
};

/** A top-up the page never heard back about and the server has not credited. */
export function TopUpUnpaidNotice({
  amountMajor,
  onRetry,
  onHide,
}: TopUpUnpaidNoticeProps) {
  const t = useTranslations("auth.subscription.balance.topup.unpaid");

  return (
    <HomeNotice
      body={t("body")}
      title={t("title", { amount: formatRubMajor(amountMajor) })}
      tone="neutral"
    >
      <div className="mt-2 flex flex-wrap gap-2">
        <button
          className={buildActionClass(false)}
          onClick={onRetry}
          type="button"
        >
          {t("retry")}
        </button>
        <button
          className={buildActionClass(false)}
          onClick={onHide}
          type="button"
        >
          {t("hide")}
        </button>
      </div>
    </HomeNotice>
  );
}
