"use client";

import {
  type FormEvent,
  type MutableRefObject,
  useEffect,
  useRef,
} from "react";

import { signOutToLogin } from "@/components/sign-out-to-login";
import { Button } from "@/components/ui/button";
import { useTranslations } from "@/lib/i18n/translate";
import { PasswordField } from "./password-field";
import { type SignInReason, useChangePassword } from "./use-change-password";

/** Shown when the password changed, or may have, and the session is gone. */
function SignInAgain({ reason }: { reason: SignInReason }) {
  const t = useTranslations("account.security.password");

  return (
    <div className="flex flex-col gap-4">
      <output className="block text-[15px]">
        {t(reason === "changed" ? "signInAgain" : "signInAgainUncertain")}
      </output>
      <Button onClick={signOutToLogin} size="lg">
        {t("goToLogin")}
      </Button>
    </div>
  );
}

export function ChangePasswordForm({
  email,
  isResultUnknownRef,
  onChanged,
  onStateChange,
}: {
  email: string;
  isResultUnknownRef: MutableRefObject<boolean>;
  onChanged: () => void;
  /** Lets the dialog stay open while a request runs. */
  onStateChange: (state: {
    isPending: boolean;
    isSignInNeeded: boolean;
  }) => void;
}) {
  const t = useTranslations("account.security.password");
  const tRoot = useTranslations();
  const formRef = useRef<HTMLFormElement>(null);
  const {
    fields,
    fieldErrors,
    formErrorKey,
    isPending,
    signInReason,
    setField,
    submit,
  } = useChangePassword({ formRef, isResultUnknownRef, onChanged });
  const isSignInNeeded = signInReason !== null;

  useEffect(() => {
    onStateChange({ isPending, isSignInNeeded });
  }, [isPending, isSignInNeeded, onStateChange]);

  const handleSubmit = (event: FormEvent): void => {
    event.preventDefault();
    submit();
  };

  if (signInReason) {
    return <SignInAgain reason={signInReason} />;
  }

  return (
    <form
      className="flex flex-col gap-2"
      noValidate
      onSubmit={handleSubmit}
      ref={formRef}
    >
      {/* Tells a password manager which account's password this is. */}
      <input
        aria-hidden
        autoComplete="username"
        className="sr-only"
        name="username"
        readOnly
        tabIndex={-1}
        type="email"
        value={email}
      />
      <PasswordField
        autoComplete="current-password"
        errorKey={fieldErrors.currentPassword}
        label={t("current")}
        name="currentPassword"
        onChange={setField}
        value={fields.currentPassword}
      />
      <PasswordField
        autoComplete="new-password"
        errorKey={fieldErrors.newPassword}
        label={t("new")}
        name="newPassword"
        onChange={setField}
        showRequirements
        value={fields.newPassword}
      />
      <PasswordField
        autoComplete="new-password"
        errorKey={fieldErrors.repeatPassword}
        label={t("repeat")}
        name="repeatPassword"
        onChange={setField}
        value={fields.repeatPassword}
      />
      {formErrorKey && (
        <p className="text-danger-ink text-sm" role="alert">
          {tRoot(formErrorKey)}
        </p>
      )}
      {/* `aria-disabled` keeps the focus here; `submit` ignores a repeat. */}
      <Button
        aria-disabled={isPending}
        className="aria-disabled:cursor-progress aria-disabled:opacity-50"
        size="lg"
        type="submit"
      >
        {isPending ? (
          <span>{t("submitting")}</span>
        ) : (
          <span>{t("submit")}</span>
        )}
      </Button>
    </form>
  );
}
