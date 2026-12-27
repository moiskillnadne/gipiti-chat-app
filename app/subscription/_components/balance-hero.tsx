import Link from "next/link";
import styles from "@/components/billing/dashboard.module.css";
import {
  ArrowRightIcon,
  InfinityIcon,
  RefreshIcon,
} from "@/components/billing/icons";
import {
  currencySymbol,
  formatCurrency,
  splitMoney,
} from "@/lib/billing/money";
import { getTranslations } from "@/lib/i18n/translate";
import type { BalanceViewState } from "@/server/modules/subscription/subscription-state";

const MANAGE_HREF = "/manage-subscription";

const WASH_CLASS: Partial<Record<BalanceViewState, string>> = {
  free_zero: styles.heroZero,
  low: styles.heroLow,
};

export type BalanceHeroProps = {
  state: BalanceViewState;
  currencyCode: string;
  minorUnits: number;
  subscriptionAmount: number;
  topupAmount: number;
  total: number;
  subResetTag: string;
  subResetText: string;
};

export async function BalanceHero({
  state,
  currencyCode,
  minorUnits,
  subscriptionAmount,
  topupAmount,
  total,
  subResetTag,
  subResetText,
}: BalanceHeroProps) {
  const t = await getTranslations("auth.subscription.balance");
  const { sign, whole: wholeGrouped, frac } = splitMoney(total, minorUnits);
  // Non-breaking group separators: the digits never split across lines,
  // only the kopecks + currency span wraps.
  const whole = wholeGrouped.replaceAll(" ", " ");
  const symbol = currencySymbol(currencyCode);
  const isZero = total === 0;
  // The top-up pool is negative only as API debt.
  const hasDebt = topupAmount < 0;

  const heroClass = [
    styles.hero,
    WASH_CLASS[state],
    isZero ? styles.balanceZero : "",
  ]
    .filter(Boolean)
    .join(" ");

  let action: string | null = null;
  if (state === "past_due") {
    action = t("heroAction.updatePayment");
  } else if (state === "cancelled") {
    action = t("heroAction.resume");
  }

  return (
    <section aria-label={t("heroLabel")} className={heroClass}>
      <div className={styles.heroWash} />
      <div className={styles.heroInner}>
        <div className={styles.heroHead}>{t("heroLabel")}</div>

        <div className={styles.balanceRow}>
          <span className={styles.balanceNum}>
            {sign}
            {whole}
          </span>
          <span className={styles.balanceTail}>
            {frac && <span className={styles.balanceFrac}>,{frac}</span>}
            <span className={styles.balanceCur}>{symbol}</span>
          </span>
        </div>

        {isZero && <div className={styles.balanceSub}>{t("zeroNote")}</div>}

        {hasDebt && (
          <div className={styles.balanceSub}>
            {t("debtNote", {
              amount: formatCurrency(-topupAmount, currencyCode, minorUnits),
            })}
          </div>
        )}

        <div className={styles.poolChips}>
          <div
            className={`${styles.poolChip} ${
              subscriptionAmount === 0 ? styles.poolChipEmpty : ""
            }`}
          >
            <div className={styles.chipHead}>
              <span
                className={`${styles.chipSwatch} ${styles.chipSwatchSub}`}
              />
              <span className={styles.chipLbl}>{t("pool.subscription")}</span>
              <span className={styles.chipTag}>
                <RefreshIcon />
                {subResetTag}
              </span>
            </div>
            <div className={styles.chipAmt}>
              {formatCurrency(subscriptionAmount, currencyCode, minorUnits)}
            </div>
            <div className={styles.chipSub}>{subResetText}</div>
          </div>

          <div
            className={`${styles.poolChip} ${
              topupAmount === 0 ? styles.poolChipEmpty : ""
            }`}
          >
            <div className={styles.chipHead}>
              <span
                className={`${styles.chipSwatch} ${styles.chipSwatchTop}`}
              />
              <span className={styles.chipLbl}>{t("pool.topup")}</span>
              <span className={styles.chipTag}>
                <InfinityIcon />
                {t("pool.topupTag")}
              </span>
            </div>
            <div className={styles.chipAmt}>
              {formatCurrency(topupAmount, currencyCode, minorUnits)}
            </div>
            <div className={styles.chipSub}>{t("pool.topupSub")}</div>
          </div>
        </div>

        {action && (
          <div className={styles.heroActions}>
            <Link
              className={`${styles.btn} ${styles.btnPrimary}`}
              href={MANAGE_HREF}
            >
              {action}
              <ArrowRightIcon />
            </Link>
          </div>
        )}
      </div>
    </section>
  );
}
