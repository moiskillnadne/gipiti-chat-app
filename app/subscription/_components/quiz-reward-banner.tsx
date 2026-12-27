"use client";

import { useQuizReward } from "@/app/account/_components/use-quiz-reward";
import styles from "@/components/billing/dashboard.module.css";
import { GiftIcon } from "@/components/billing/icons";
import { QuizWizard } from "@/components/quiz/quiz-wizard";
import { useTranslations } from "@/lib/i18n/translate";

export type QuizRewardBannerProps = {
  bonusAmount: string;
};

export function QuizRewardBanner({ bonusAmount }: QuizRewardBannerProps) {
  const t = useTranslations("onboardingQuiz.banner");
  const { config, isOpen, openQuiz, handleComplete, handleOpenChange } =
    useQuizReward(bonusAmount);

  return (
    <>
      <div className={`${styles.banner} ${styles.bannerReward}`}>
        <span className={styles.rewardGift}>
          <GiftIcon />
        </span>

        <div className={styles.bannerBody}>
          <b>
            {t("title")}
            <span className={styles.rewardAmount}>
              {t("amount", { amount: bonusAmount })}
            </span>
          </b>
          <span>{t("body")}</span>
        </div>

        <div className={styles.bannerActions}>
          <button
            className={`${styles.btn} ${styles.btnReward} ${styles.btnSm}`}
            onClick={openQuiz}
            type="button"
          >
            {t("action")}
          </button>
        </div>
      </div>

      <QuizWizard
        config={config}
        onComplete={handleComplete}
        onOpenChange={handleOpenChange}
        open={isOpen}
      />
    </>
  );
}
