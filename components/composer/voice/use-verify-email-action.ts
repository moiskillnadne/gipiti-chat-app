"use client";

import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useCallback, useRef } from "react";
import { toast } from "sonner";

import { resendVerificationCode } from "@/app/(auth)/actions";
import { useTranslations } from "@/lib/i18n/translate";
import { sendVerificationCodeAndOpen } from "./verify-email-action";

const sendCode = (email: string): ReturnType<typeof resendVerificationCode> => {
  const formData = new FormData();
  formData.set("email", email);

  return resendVerificationCode({ status: "idle" }, formData);
};

/** What the "confirm email" button of the dictation refusal does. */
export const useVerifyEmailAction = (): (() => void) => {
  const tVoice = useTranslations("chat.input.voice");
  const router = useRouter();
  const { data: session } = useSession();
  const email = session?.user?.email;
  const isSendingRef = useRef(false);

  return useCallback(() => {
    sendVerificationCodeAndOpen({
      email,
      isSendingRef,
      sendCode,
      openPage: (path) => router.push(path),
      showSendError: () => toast.error(tVoice("verifyEmailSendError")),
    });
  }, [email, router, tVoice]);
};
