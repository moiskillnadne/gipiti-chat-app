"use client";

import { useRouter } from "next/navigation";
import { getSession } from "next-auth/react";
import { useCallback, useRef } from "react";
import { toast } from "sonner";

import { resendVerificationCode } from "@/app/(auth)/actions";
import { useTranslations } from "@/lib/i18n/translate";
import {
  sendVerificationCodeAndOpen,
  type VerifyEmailOutcome,
} from "./verify-email-action";

const sendCode = (email: string): ReturnType<typeof resendVerificationCode> => {
  const formData = new FormData();
  formData.set("email", email);

  return resendVerificationCode({ status: "idle" }, formData);
};

const getEmail = async (): Promise<string | null | undefined> => {
  const session = await getSession({ broadcast: false });

  return session?.user?.email;
};

/**
 * What a "confirm email" button does. The dictation toast keeps the callback of
 * the render in which the mic was pressed, and a press right after the page
 * opened comes before `useSession` has loaded. So the email is asked for at the
 * click.
 */
export const useVerifyEmailAction = (): (() => Promise<VerifyEmailOutcome>) => {
  const t = useTranslations("chat.emailVerification");
  const router = useRouter();
  const isSendingRef = useRef(false);

  return useCallback(() => {
    return sendVerificationCodeAndOpen({
      getEmail,
      isSendingRef,
      sendCode,
      openPage: (path) => router.push(path),
      showSendError: () => toast.error(t("sendError")),
    });
  }, [router, t]);
};
