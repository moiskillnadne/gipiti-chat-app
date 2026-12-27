import Link from "next/link";
import { TopUpButton } from "@/app/account/_components/top-up-button";
import type { MoneyDto } from "@/client/shared/api/types";
import styles from "@/components/billing/dashboard.module.css";
import {
  ArrowRightIcon,
  BoltIcon,
  GiftIcon,
  InfinityIcon,
} from "@/components/billing/icons";
import { minorToMajorUnits } from "@/lib/billing/money";
import { getTranslations } from "@/lib/i18n/translate";
import type { BalanceViewState } from "@/server/modules/subscription/subscription-state";

const SUBSCRIBE_HREF = "/manage-subscription";

export type FreeSideCardProps = {
  /** Null when the account gets no welcome bonus: the line is not shown. */
  welcomeAmount: string | null;
  state: BalanceViewState;
  /** The balance can be topped up. */
  canTopUp: boolean;
  topupMin: MoneyDto | null;
  /** Minor-unit exponent of `topupMin.currencyCode`. */
  topupMinorUnits: number;
  /** The top-up widget also offers SBP, T-Pay and SberPay. */
  hasAlternativePaymentMethods: boolean;
};

export async function FreeSideCard({
  welcomeAmount,
  state,
  canTopUp,
  topupMin,
  topupMinorUnits,
  hasAlternativePaymentMethods,
}: FreeSideCardProps) {
  const t = await getTranslations("auth.subscription.balance.free");
  const subscribeVariant = canTopUp ? styles.btnOutline : styles.btnPrimary;

  return (
    <section aria-label={t("title")} className={styles.card}>
      <div className={styles.cardHead}>
        <h3 className={styles.cardTitle}>{t("title")}</h3>
        <span className={styles.cardMeta}>{t("badge")}</span>
      </div>

      <div className={styles.planRow}>
        <span className={styles.planNm}>
          {t("name")}
          <span className={styles.planNmEm}>{t("tagline")}</span>
        </span>
        <span className={styles.planPr}>
          {t("priceLabel")}
          <b>{t("priceValue")}</b>
        </span>
      </div>

      <div className={styles.freeFeatures}>
        <span className={styles.freeFeature}>
          <BoltIcon />
          {t("features.models")}
        </span>
        <span className={styles.freeFeature}>
          <InfinityIcon />
          {t("features.payg")}
        </span>
        {welcomeAmount !== null && (
          <span className={styles.freeFeature}>
            <GiftIcon />
            {t("features.welcome", { amount: welcomeAmount })}
          </span>
        )}
      </div>

      <div className={styles.freeCtas}>
        {canTopUp && topupMin !== null && (
          <TopUpButton
            hasAlternativePaymentMethods={hasAlternativePaymentMethods}
            isFullWidth
            minAmountMajor={minorToMajorUnits(
              topupMin.amountMinor,
              topupMinorUnits
            )}
            minorUnits={topupMinorUnits}
            state={state}
          />
        )}
        <Link
          className={`${styles.btn} ${subscribeVariant} ${styles.btnFull}`}
          href={SUBSCRIBE_HREF}
        >
          {t("subscribe")}
          <ArrowRightIcon />
        </Link>
        <Link
          className={`${styles.btn} ${styles.btnGhost} ${styles.btnFull}`}
          href={SUBSCRIBE_HREF}
        >
          {t("comparePlans")}
        </Link>
      </div>
    </section>
  );
}
