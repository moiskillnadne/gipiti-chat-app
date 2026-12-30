"use client";

import { OtpInputs } from "@/app/subscription/verify-email/_components/otp-inputs";
import { useTranslations } from "@/lib/i18n/translate";
import { CODE_LENGTH, formatCountdown } from "../_lib/set-password";
import { PasswordField } from "./password-field";
import { useCountdown } from "./use-countdown";
import type { SetPasswordState } from "./use-set-password";

/** The code is sent with the passwords, not as soon as it is complete. */
const ignoreComplete = (): void => {
  // Nothing to do until the form is sent.
};

function Resend({ state }: { state: SetPasswordState }) {
  const t = useTranslations("account.security.methods.setPassword");
  const tCode = useTranslations("auth.external.code");
  const seconds = useCountdown(state.resendAt);

  if (seconds > 0) {
    return (
      <p className="flex min-h-11 items-center text-[13px] text-ink-3">
        {t("wait", { time: formatCountdown(seconds) })}
      </p>
    );
  }

  return (
    <button
      aria-disabled={state.isPending}
      className="min-h-11 self-start text-[15px] underline underline-offset-4"
      onClick={state.requestCode}
      type="button"
    >
      {tCode("resend")}
    </button>
  );
}

/** The code from the letter and the new password twice. */
export function PasswordCodeStep({
  state,
  email,
}: {
  state: SetPasswordState;
  email: string;
}) {
  const t = useTranslations("account.security.methods.setPassword");
  const tCode = useTranslations("auth.external.code");
  const tRoot = useTranslations();
  const { fieldErrors, attemptsLeft } = state;

  return (
    <>
      <p className="text-[15px] text-ink-2 [overflow-wrap:anywhere]">
        {t("codeSent", { email })}
      </p>
      <fieldset className="flex min-w-0 flex-col [&>div]:mt-0!" data-code-field>
        <legend className="mb-2 text-sm">{t("code")}</legend>
        <OtpInputs
          codeLength={CODE_LENGTH}
          digitLabel={(position) => tCode("digit", { number: position })}
          digits={state.digits}
          disabled={false}
          onComplete={ignoreComplete}
          setDigits={state.setDigits}
          status={fieldErrors.code ? "error" : "idle"}
        />
      </fieldset>
      {fieldErrors.code && (
        <p className="text-danger-ink text-sm" role="alert">
          {tRoot(fieldErrors.code)}
          {attemptsLeft !== null &&
            ` ${t("attemptsLeft", { count: attemptsLeft })}`}
        </p>
      )}
      <Resend state={state} />
      <PasswordField
        autoComplete="new-password"
        errorKey={fieldErrors.newPassword}
        label={t("newPassword")}
        name="newPassword"
        onChange={(_, value) => state.setPassword("newPassword", value)}
        showRequirements
        value={state.passwords.newPassword}
      />
      <PasswordField
        autoComplete="new-password"
        errorKey={fieldErrors.repeatPassword}
        label={t("repeatPassword")}
        name="repeatPassword"
        onChange={(_, value) => state.setPassword("repeatPassword", value)}
        value={state.passwords.repeatPassword}
      />
    </>
  );
}
