import Link from "next/link";
import type { MoneyDto } from "@/client/shared/api/types";
import { minorToMajorUnits } from "@/lib/billing/money";
import { getTranslations } from "@/lib/i18n/translate";
import { isTopupEnabled } from "@/server/flags";
import type { BalanceViewState } from "@/server/modules/subscription/subscription-state";
import { cn } from "../../../lib/utils";
import styles from "./dashboard.module.css";
import { CardIcon } from "./icons";
import { TopUpButton } from "./top-up-button";

const MANAGE_HREF = "/subscription/manage";

export type PlanCardData = {
  displayName: string;
  planTag: string;
  formattedPrice: string;
  nextPaymentLabel: string;
  nextPaymentDate: string | null;
  nextPaymentAmount: string | null;
  cardMask: string | null;
};

type PlanCardProps = {
  data: PlanCardData;
  state: BalanceViewState;
  /**
   * The smallest top-up of this user, from `GET /me` (lowered for testers).
   * Null when the user cannot top up (the balance is in a currency the
   * payment widget does not charge): the button is not offered then.
   */
  topupMin: MoneyDto | null;
  /** Minor-unit exponent of `topupMin.currencyCode` (not of the balance's currency). */
  topupMinorUnits: number;
  dimmed?: boolean;
};

export async function PlanCard({
  data,
  state,
  topupMin,
  topupMinorUnits,
  dimmed = false,
}: PlanCardProps) {
  const [t, isTopupOn] = await Promise.all([
    getTranslations("auth.subscription.balance.plan"),
    isTopupEnabled(),
  ]);
  const showTopup = isTopupOn && topupMin !== null;
  const cardClass = [styles.card, dimmed ? styles.cardDimmed : ""]
    .filter(Boolean)
    .join(" ");
  const metaLabel = t("metaActive");

  return (
    <section aria-label={t("title")} className={cardClass}>
      <div className={styles.cardHead}>
        <h3 className={styles.cardTitle}>{t("title")}</h3>
        <span className={styles.cardMeta}>{metaLabel}</span>
      </div>

      <div className={styles.planRow}>
        <span className={styles.planNm}>
          {data.displayName}
          <span className={styles.planNmEm}>{data.planTag}</span>
        </span>
        <span className={styles.planPr}>
          {t("priceLabel")}
          <b>{data.formattedPrice}</b>
        </span>
      </div>

      <div className={styles.planKvList}>
        {data.nextPaymentDate && (
          <div className={styles.planKv}>
            <span className={styles.planKvK}>{data.nextPaymentLabel}</span>
            <span className={styles.planKvV}>
              {data.nextPaymentDate}
              {data.nextPaymentAmount && (
                <>
                  {" · "}
                  <span className={styles.planKvVMono}>
                    {data.nextPaymentAmount}
                  </span>
                </>
              )}
            </span>
          </div>
        )}
        {data.cardMask && (
          <div className={styles.planKv}>
            <span className={styles.planKvK}>{t("paymentMethod")}</span>
            <span
              className={cn(
                styles.planKvV,
                styles.planKvVMono,
                styles.cardMask
              )}
            >
              <CardIcon height={12} width={12} /> {data.cardMask}
            </span>
          </div>
        )}
      </div>

      <div className={styles.planActions}>
        {showTopup && (
          <TopUpButton
            minAmountMajor={minorToMajorUnits(
              topupMin.amountMinor,
              topupMinorUnits
            )}
            minorUnits={topupMinorUnits}
            state={state}
          />
        )}
        <Link
          className={`${styles.btn} ${styles.btnOutline} ${styles.btnSm}`}
          href={MANAGE_HREF}
        >
          {t("manage")}
        </Link>
      </div>
    </section>
  );
}
