"use client";

import { Gift } from "lucide-react";
import { useQuizReward } from "@/app/subscription/_components/use-quiz-reward";
import { QuizWizard } from "@/components/quiz/quiz-wizard";
import { useTranslations } from "@/lib/i18n/translate";
import { SettingsRow } from "./settings-row";

export function QuizBonusRow({
  bonusText,
  amountText,
}: {
  bonusText: string;
  amountText: string;
}) {
  const t = useTranslations("account.bonus");
  const { config, isOpen, openQuiz, handleComplete, handleOpenChange } =
    useQuizReward(bonusText);

  return (
    <>
      <SettingsRow
        action={{ onClick: openQuiz }}
        icon={<Gift />}
        label={t("quiz")}
        value={amountText}
        valueTone="success"
      />
      <QuizWizard
        config={config}
        onComplete={handleComplete}
        onOpenChange={handleOpenChange}
        open={isOpen}
      />
    </>
  );
}
