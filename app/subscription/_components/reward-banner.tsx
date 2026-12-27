"use client";

import { useResendVerification } from "@/app/account/_components/use-resend-verification";
import styles from "@/components/billing/dashboard.module.css";
import { GiftIcon } from "@/components/billing/icons";
import { useTranslations } from "@/lib/i18n/translate";

export type RewardBannerProps = {
  email: string;
  /** Null when the account gets no bonus: the banner only asks to confirm. */
  bonusAmount: string | null;
};

export function RewardBanner({ email, bonusAmount }: RewardBannerProps) {
  const t = useTranslations("auth.subscription.balance.banner.reward");
  const { formAction, isPending } = useResendVerification();

  return (
    <div className={`${styles.banner} ${styles.bannerReward}`}>
      <span className={styles.rewardGift}>
        <GiftIcon />
      </span>

      <div className={styles.bannerBody}>
        <b>
          {bonusAmount === null ? t("titleNoBonus") : t("title")}
          {bonusAmount !== null && (
            <span className={styles.rewardAmount}>
              {t("amount", { amount: bonusAmount })}
            </span>
          )}
        </b>
        <span>{bonusAmount === null ? t("bodyNoBonus") : t("body")}</span>
      </div>

      <form action={formAction} className={styles.bannerActions}>
        <input name="email" type="hidden" value={email} />
        <button
          className={`${styles.btn} ${styles.btnReward} ${styles.btnSm}`}
          disabled={isPending}
          type="submit"
        >
          {t("action")}
        </button>
      </form>
    </div>
  );
}
