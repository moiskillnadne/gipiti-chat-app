"use client";

import { signOut } from "next-auth/react";
import { type FormEvent, useEffect, useRef } from "react";

import { Button } from "@/components/ui/button";
import { useTranslations } from "@/lib/i18n/translate";
import { PasswordField } from "./password-field";
import { useChangePassword } from "./use-change-password";

/** Shown when the password changed but this browser lost its session. */
function SignInAgain() {
  const t = useTranslations("account.security.password");

  return (
    <div className="flex flex-col gap-4">
      <output className="block text-[15px]">{t("signInAgain")}</output>
      <Button onClick={() => signOut({ redirectTo: "/login" })} size="lg">
        {t("goToLogin")}
      </Button>
    </div>
  );
}

export function ChangePasswordForm({
  email,
  onStateChange,
}: {
  email: string;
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
    isSignInNeeded,
    setField,
    submit,
  } = useChangePassword(formRef);

  useEffect(() => {
    onStateChange({ isPending, isSignInNeeded });
  }, [isPending, isSignInNeeded, onStateChange]);

  const handleSubmit = (event: FormEvent): void => {
    event.preventDefault();
    submit();
  };

  if (isSignInNeeded) {
    return <SignInAgain />;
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
      <Button disabled={isPending} size="lg" type="submit">
        {isPending ? (
          <span>{t("submitting")}</span>
        ) : (
          <span>{t("submit")}</span>
        )}
      </Button>
    </form>
  );
}
