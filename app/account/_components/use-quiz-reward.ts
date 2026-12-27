"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  getApiErrorMessageKey,
  getApiErrorReason,
} from "@/client/shared/api/errors";
import { api } from "@/client/shared/api/orpc-client";
import { useOnboardingQuizConfig } from "@/components/quiz/use-onboarding-quiz-config";
import { toast } from "@/components/toast";
import { useTranslations } from "@/lib/i18n/translate";
import { ONBOARDING_QUIZ_KEY, type QuizAnswers } from "@/lib/quiz/types";

export type QuizReward = {
  config: ReturnType<typeof useOnboardingQuizConfig>;
  isOpen: boolean;
  openQuiz: () => void;
  handleComplete: (answers: QuizAnswers) => Promise<void>;
  handleOpenChange: (next: boolean) => void;
};

/** The state of the onboarding quiz that pays a one-time bonus. */
export function useQuizReward(bonusAmount: string): QuizReward {
  const tErrors = useTranslations("errors");
  const tApi = useTranslations("onboardingQuiz.api");
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [isCompleted, setIsCompleted] = useState(false);
  const config = useOnboardingQuizConfig(bonusAmount);

  const handleComplete = async (answers: QuizAnswers): Promise<void> => {
    try {
      await api.me.quizzes.submit({ quizKey: ONBOARDING_QUIZ_KEY, answers });
    } catch (error) {
      // The server no longer sends a localized message, so the page picks one.
      // `null` means the call was aborted by the page itself: no toast.
      const errorKey = getApiErrorMessageKey(error);
      if (errorKey) {
        const isEmailNotVerified =
          getApiErrorReason(error) === "email_not_verified";
        toast({
          type: "error",
          description: isEmailNotVerified
            ? tApi("emailNotVerified")
            : tErrors(errorKey),
        });
      }
      // The wizard shows its own failure state when this rejects.
      throw new Error("quiz_submit_failed");
    }

    setIsCompleted(true);
  };

  const handleOpenChange = (next: boolean): void => {
    setIsOpen(next);
    // Once the reward screen is dismissed, refresh so the server re-queries
    // completion and hides the invitation.
    if (!next && isCompleted) {
      router.refresh();
    }
  };

  return {
    config,
    isOpen,
    openQuiz: () => setIsOpen(true),
    handleComplete,
    handleOpenChange,
  };
}
