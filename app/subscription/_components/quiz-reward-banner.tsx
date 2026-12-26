"use client";

import { QuizWizard } from "@/components/quiz/quiz-wizard";
import { useTranslations } from "@/lib/i18n/translate";
import styles from "./dashboard.module.css";
import { GiftIcon } from "./icons";
import { useQuizReward } from "./use-quiz-reward";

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
