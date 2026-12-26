"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef } from "react";
import {
  type ResendVerificationActionState,
  resendVerificationCode,
} from "@/app/(auth)/actions";
import { toast } from "@/components/toast";
import { VERIFY_EMAIL_PATH } from "@/lib/auth/verify-email-path";
import { useTranslations } from "@/lib/i18n/translate";

const INITIAL_STATE: ResendVerificationActionState = { status: "idle" };

export type ResendVerification = {
  formAction: (formData: FormData) => void;
  isPending: boolean;
};

/**
 * The "confirm your email" action of a form with an `email` field: sends the
 * code and moves on to the page where it is entered.
 */
export function useResendVerification(): ResendVerification {
  const t = useTranslations("auth.subscription.balance.banner.reward");
  const router = useRouter();
  const [state, formAction, isPending] = useActionState(
    resendVerificationCode,
    INITIAL_STATE
  );
  const lastHandledStatus =
    useRef<ResendVerificationActionState["status"]>("idle");

  useEffect(() => {
    if (state.status === lastHandledStatus.current) {
      return;
    }
    lastHandledStatus.current = state.status;

    // The code was just sent (or was sent very recently) — take the user to the
    // confirmation page where they enter the 6-digit code.
    if (state.status === "success" || state.status === "rate_limited") {
      router.push(VERIFY_EMAIL_PATH);
      return;
    }

    if (state.status === "failed" || state.status === "invalid_data") {
      toast({ type: "error", description: t("sendError") });
    }
  }, [state.status, router, t]);

  return { formAction, isPending };
}
