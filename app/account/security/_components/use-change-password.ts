"use client";

import { useRouter } from "next/navigation";
import { type MutableRefObject, type RefObject, useRef, useState } from "react";

import { api } from "@/client/shared/api/orpc-client";
import { signOutToLogin } from "@/components/sign-out-to-login";
import { toast } from "@/components/toast";
import { useTranslations } from "@/lib/i18n/translate";
import {
  describePasswordChangeFailure,
  EMPTY_PASSWORD_FIELDS,
  type PasswordFieldErrors,
  type PasswordFieldName,
  type PasswordFields,
  validatePasswordFields,
} from "../_lib/password-change";

/** Whether the password is known to have changed, or only may have. */
export type SignInReason = "changed" | "uncertain";

export type ChangePasswordForm = {
  fields: PasswordFields;
  fieldErrors: PasswordFieldErrors;
  formErrorKey: string | null;
  isPending: boolean;
  /** Set when this browser has to sign in again. */
  signInReason: SignInReason | null;
  setField: (name: PasswordFieldName, value: string) => void;
  submit: () => Promise<void>;
};

export const useChangePassword = ({
  formRef,
  isResultUnknownRef,
  onChanged,
}: {
  formRef: RefObject<HTMLFormElement | null>;
  /** Owned by the caller, so that it outlives a closed dialog. */
  isResultUnknownRef: MutableRefObject<boolean>;
  onChanged: () => void;
}): ChangePasswordForm => {
  const t = useTranslations("account.security.password");
  const router = useRouter();
  const [fields, setFields] = useState(EMPTY_PASSWORD_FIELDS);
  const [fieldErrors, setFieldErrors] = useState<PasswordFieldErrors>({});
  const [formErrorKey, setFormErrorKey] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const [signInReason, setSignInReason] = useState<SignInReason | null>(null);
  const isRunning = useRef(false);

  const focusField = (name: string): void => {
    const input = formRef.current?.elements.namedItem(name);
    if (input instanceof HTMLInputElement) {
      input.focus();
    }
  };

  const setField = (name: PasswordFieldName, value: string): void => {
    setFields((current) => ({ ...current, [name]: value }));
    setFieldErrors((current) => ({ ...current, [name]: undefined }));
    setFormErrorKey(null);
  };

  const showFailure = async (error: unknown): Promise<void> => {
    const failure = describePasswordChangeFailure(error, {
      isResultUnknown: isResultUnknownRef.current,
    });

    if (failure.kind === "session_lost") {
      await signOutToLogin();
      return;
    }
    if (failure.kind === "sign_in_again_uncertain") {
      setSignInReason("uncertain");
      return;
    }
    if (failure.kind === "result_unknown") {
      isResultUnknownRef.current = true;
    }
    if (failure.kind === "field") {
      setFieldErrors({ [failure.field]: failure.messageKey });
      focusField(failure.field);
      return;
    }
    setFormErrorKey(failure.messageKey);
  };

  const submit = async (): Promise<void> => {
    if (isRunning.current) {
      return;
    }
    const errors = validatePasswordFields(fields);
    const firstInvalid = Object.keys(errors)[0];
    setFieldErrors(errors);
    setFormErrorKey(null);
    if (firstInvalid) {
      focusField(firstInvalid);
      return;
    }

    isRunning.current = true;
    setIsPending(true);
    try {
      const { sessionRenewed } = await api.auth.password.change({
        currentPassword: fields.currentPassword,
        newPassword: fields.newPassword,
      });
      isResultUnknownRef.current = false;
      if (!sessionRenewed) {
        setFields(EMPTY_PASSWORD_FIELDS);
        setSignInReason("changed");
        return;
      }
      toast({ type: "success", description: t("changed") });
      onChanged();
      router.refresh();
    } catch (error) {
      await showFailure(error);
    } finally {
      isRunning.current = false;
      setIsPending(false);
    }
  };

  return {
    fields,
    fieldErrors,
    formErrorKey,
    isPending,
    signInReason,
    setField,
    submit,
  };
};
