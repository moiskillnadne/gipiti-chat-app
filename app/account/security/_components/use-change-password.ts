"use client";

import { useRouter } from "next/navigation";
import { signOut } from "next-auth/react";
import { type RefObject, useRef, useState } from "react";

import { api } from "@/client/shared/api/orpc-client";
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

export type ChangePasswordForm = {
  fields: PasswordFields;
  fieldErrors: PasswordFieldErrors;
  formErrorKey: string | null;
  isPending: boolean;
  /** The password is changed, but this browser has to sign in again. */
  isSignInNeeded: boolean;
  setField: (name: PasswordFieldName, value: string) => void;
  submit: () => Promise<void>;
};

export const useChangePassword = (
  formRef: RefObject<HTMLFormElement | null>
): ChangePasswordForm => {
  const t = useTranslations("account.security.password");
  const router = useRouter();
  const [fields, setFields] = useState(EMPTY_PASSWORD_FIELDS);
  const [fieldErrors, setFieldErrors] = useState<PasswordFieldErrors>({});
  const [formErrorKey, setFormErrorKey] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const [isSignInNeeded, setIsSignInNeeded] = useState(false);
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
    const failure = describePasswordChangeFailure(error);

    if (failure.kind === "session_lost") {
      await signOut({ redirectTo: "/login" });
      return;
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
      setFields(EMPTY_PASSWORD_FIELDS);
      if (!sessionRenewed) {
        setIsSignInNeeded(true);
        return;
      }
      toast({ type: "success", description: t("changed") });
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
    isSignInNeeded,
    setField,
    submit,
  };
};
