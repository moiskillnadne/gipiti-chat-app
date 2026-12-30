"use client";

import { useRouter } from "next/navigation";
import { type SetStateAction, useRef, useState } from "react";

import { api } from "@/client/shared/api/orpc-client";
import { signOutToLogin } from "@/components/sign-out-to-login";
import { toast } from "@/components/toast";
import { useTranslations } from "@/lib/i18n/translate";
import {
  CODE_LENGTH,
  describeRequestCodeFailure,
  describeSetPasswordFailure,
  type SetPasswordFailure,
  type SetPasswordFieldErrors,
  type SetPasswordFieldName,
  validateSetPassword,
} from "../_lib/set-password";
import type { SignInReason } from "./use-change-password";

const emptyDigits = (): string[] => new Array<string>(CODE_LENGTH).fill("");

/**
 * The state of setting the first password. It lives outside the dialog's body,
 * so that closing keeps the step and the timer of the letter.
 */
export const useSetPassword = ({
  onDone,
  onAlreadySet,
}: {
  onDone: () => Promise<void>;
  onAlreadySet: () => Promise<void>;
}) => {
  const t = useTranslations("account.security.methods.setPassword");
  const router = useRouter();
  const [isCodeStep, setIsCodeStep] = useState(false);
  const [digits, setDigits] = useState(emptyDigits);
  const [passwords, setPasswords] = useState({
    newPassword: "",
    repeatPassword: "",
  });
  const [fieldErrors, setFieldErrors] = useState<SetPasswordFieldErrors>({});
  const [attemptsLeft, setAttemptsLeft] = useState<number | null>(null);
  const [formErrorKey, setFormErrorKey] = useState<string | null>(null);
  const [resendAt, setResendAt] = useState(0);
  const [isPending, setIsPending] = useState(false);
  const [signInReason, setSignInReason] = useState<SignInReason | null>(null);
  const isRunning = useRef(false);
  const isResultUnknownRef = useRef(false);

  const clearErrors = (): void => {
    setFieldErrors({});
    setAttemptsLeft(null);
    setFormErrorKey(null);
  };

  const startCooldown = (seconds: number): void => {
    setIsCodeStep(true);
    setResendAt(Date.now() + seconds * 1000);
  };

  const showAlreadySet = async (): Promise<void> => {
    setFormErrorKey("account.security.methods.setPassword.alreadySet");
    await onAlreadySet();
    router.refresh();
  };

  /** One request at a time. */
  const run = async (request: () => Promise<void>): Promise<void> => {
    if (isRunning.current) {
      return;
    }
    isRunning.current = true;
    setIsPending(true);
    try {
      await request();
    } finally {
      isRunning.current = false;
      setIsPending(false);
    }
  };

  const requestCode = (): Promise<void> =>
    run(async () => {
      clearErrors();
      try {
        const { resendInSeconds } =
          await api.me.signInMethods.requestPasswordCode();
        setDigits(emptyDigits());
        startCooldown(resendInSeconds);
      } catch (error) {
        const failure = describeRequestCodeFailure(error);
        if (failure.kind === "wait") {
          startCooldown(failure.seconds);
        } else if (failure.kind === "session_lost") {
          await signOutToLogin();
        } else if (failure.kind === "already_set") {
          await showAlreadySet();
        } else {
          setFormErrorKey(failure.messageKey);
        }
      }
    });

  const showFailure = async (failure: SetPasswordFailure): Promise<void> => {
    if (failure.kind === "session_lost") {
      await signOutToLogin();
    } else if (failure.kind === "sign_in_again_uncertain") {
      setSignInReason("uncertain");
    } else if (failure.kind === "already_set") {
      await showAlreadySet();
    } else if (failure.kind === "field") {
      setFieldErrors({ [failure.field]: failure.messageKey });
      setAttemptsLeft(failure.attemptsLeft ?? null);
      if (failure.isCodeSpent) {
        setDigits(emptyDigits());
      }
    } else {
      if (failure.kind === "result_unknown") {
        isResultUnknownRef.current = true;
      }
      setFormErrorKey(failure.messageKey);
    }
  };

  /** Answers the field that needs attention, if any. */
  const submit = async (): Promise<SetPasswordFieldName | null> => {
    const input = { code: digits.join(""), ...passwords };
    const errors = validateSetPassword(input);
    clearErrors();
    setFieldErrors(errors);
    const invalid = Object.keys(errors)[0] as SetPasswordFieldName | undefined;
    if (invalid) {
      return invalid;
    }

    let refused: SetPasswordFieldName | null = null;
    await run(async () => {
      try {
        const { sessionRenewed } = await api.me.signInMethods.setPassword({
          code: input.code,
          newPassword: input.newPassword,
        });
        isResultUnknownRef.current = false;
        if (!sessionRenewed) {
          setSignInReason("changed");
          return;
        }
        setPasswords({ newPassword: "", repeatPassword: "" });
        toast({ type: "success", description: t("done") });
        await onDone();
        router.refresh();
      } catch (error) {
        const failure = describeSetPasswordFailure(error, {
          isResultUnknown: isResultUnknownRef.current,
        });
        refused = failure.kind === "field" ? failure.field : null;
        await showFailure(failure);
      }
    });

    return refused;
  };

  return {
    isCodeStep,
    digits,
    /** For typing: a new code leaves the old one's error behind. */
    setDigits: (next: SetStateAction<string[]>): void => {
      setDigits(next);
      setFieldErrors((current) => ({ ...current, code: undefined }));
      setAttemptsLeft(null);
    },
    passwords,
    fieldErrors,
    attemptsLeft,
    formErrorKey,
    resendAt,
    isPending,
    signInReason,
    requestCode,
    submit,
    setPassword: (name: "newPassword" | "repeatPassword", value: string) => {
      setPasswords((current) => ({ ...current, [name]: value }));
      setFieldErrors((current) => ({ ...current, [name]: undefined }));
      setFormErrorKey(null);
    },
    /** What is typed does not outlive the dialog. */
    forgetPasswords: (): void => {
      setPasswords({ newPassword: "", repeatPassword: "" });
      clearErrors();
    },
  };
};

export type SetPasswordState = ReturnType<typeof useSetPassword>;
