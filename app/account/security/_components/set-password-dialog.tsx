"use client";

import { type FormEvent, useEffect, useId, useRef } from "react";

import { ResponsiveDialog } from "@/components/projects/sheets/responsive-dialog";
import { signOutToLogin } from "@/components/sign-out-to-login";
import { useTranslations } from "@/lib/i18n/translate";
import { buildActionClass } from "../../_components/access-links";
import { buildControlRef } from "./control-ref";
import { PasswordCodeStep } from "./password-code-step";
import { useSetPassword } from "./use-set-password";

const FIELD_SELECTORS = {
  code: "[data-code-field] input",
  newPassword: "input[name=newPassword]",
  repeatPassword: "input[name=repeatPassword]",
} as const;

/** Stays mounted while closed: it keeps the step and the letter's timer. */
export function SetPasswordDialog({
  isOpen,
  email,
  serviceName,
  onClose,
  onDone,
  onAlreadySet,
}: {
  isOpen: boolean;
  email: string;
  /** The service the person signs in with now, for the hint. */
  serviceName: string | null;
  onClose: () => void;
  onDone: () => Promise<void>;
  onAlreadySet: () => Promise<void>;
}) {
  const t = useTranslations("account.security.methods.setPassword");
  const tPassword = useTranslations("account.security.password");
  const tRoot = useTranslations();
  const formId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const state = useSetPassword({ onDone, onAlreadySet });
  const { isCodeStep, isPending, signInReason } = state;

  const focusField = (name: keyof typeof FIELD_SELECTORS): void => {
    formRef.current
      ?.querySelector<HTMLInputElement>(FIELD_SELECTORS[name])
      ?.focus();
  };

  // The button that was pressed is still there, but the code comes next.
  useEffect(() => {
    if (isCodeStep) {
      formRef.current
        ?.querySelector<HTMLInputElement>(FIELD_SELECTORS.code)
        ?.focus();
    }
  }, [isCodeStep]);

  const close = (): void => {
    // Closing mid-request would lose the answer.
    if (isPending) {
      return;
    }
    // There is no session to stay with.
    if (signInReason) {
      signOutToLogin();
      return;
    }
    state.forgetPasswords();
    onClose();
  };

  const handleSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!isCodeStep) {
      await state.requestCode();
      return;
    }
    const invalid = await state.submit();
    if (invalid) {
      focusField(invalid);
    }
  };

  if (!isOpen) {
    return null;
  }

  let submitLabel = isCodeStep ? t("submit") : t("getCode");
  if (signInReason) {
    submitLabel = tPassword("goToLogin");
  }

  return (
    <ResponsiveDialog
      footer={
        <button
          aria-disabled={isPending}
          className={`${buildActionClass(true)} min-h-12 flex-1 aria-disabled:cursor-progress aria-disabled:opacity-50 md:min-h-11 md:flex-none`}
          form={signInReason ? undefined : formId}
          onClick={signInReason ? () => signOutToLogin() : undefined}
          type={signInReason ? "button" : "submit"}
        >
          {submitLabel}
        </button>
      }
      isLocked={isPending}
      onClose={close}
      returnFocusRef={buildControlRef("password")}
      title={t("title")}
    >
      {signInReason ? (
        <output className="block pb-2 text-[15px]">
          {t(
            signInReason === "changed" ? "signInAgain" : "signInAgainUncertain"
          )}
        </output>
      ) : (
        <form
          className="flex flex-col gap-3 pb-1"
          id={formId}
          noValidate
          onSubmit={handleSubmit}
          ref={formRef}
        >
          {serviceName && (
            <p className="text-[15px] text-ink-2">
              {t("hint", { service: serviceName })}
            </p>
          )}
          <p className="text-[13px] text-ink-3">{tPassword("hint")}</p>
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
          {isCodeStep ? (
            <PasswordCodeStep email={email} state={state} />
          ) : (
            <p className="text-[15px] text-ink-2 [overflow-wrap:anywhere]">
              {t("codeIntro", { email })}
            </p>
          )}
          {state.formErrorKey && (
            <p className="text-danger-ink text-sm" role="alert">
              {tRoot(state.formErrorKey)}
            </p>
          )}
        </form>
      )}
    </ResponsiveDialog>
  );
}
