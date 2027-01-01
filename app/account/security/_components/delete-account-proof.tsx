"use client";

import { useId } from "react";

import { OtpInputs } from "@/app/subscription/verify-email/_components/otp-inputs";
import { useTranslations } from "@/lib/i18n/translate";
import { hasCodeStep } from "../_lib/deletion-letter";
import { CODE_LENGTH, formatCountdown } from "../_lib/set-password";
import { PasswordField } from "./password-field";
import { useCountdown } from "./use-countdown";
import type { DeleteAccountState } from "./use-delete-account";
import type { DeletionCodeState } from "./use-deletion-code";

/** The code is sent with the button, not as soon as it is complete. */
const ignoreComplete = (): void => {
  // Nothing to do until the form is sent.
};

function Resend({
  code,
  onResend,
}: {
  code: DeletionCodeState;
  onResend: () => void;
}) {
  const t = useTranslations("account.security.deletion");
  const tCode = useTranslations("auth.external.code");
  const seconds = useCountdown(code.resendAt);

  if (seconds > 0) {
    return (
      <p className="flex min-h-11 items-center text-[13px] text-ink-3">
        {t("wait", { time: formatCountdown(seconds) })}
      </p>
    );
  }

  return (
    <button
      aria-disabled={code.isSending}
      className="min-h-11 self-start text-[15px] underline underline-offset-4"
      onClick={onResend}
      type="button"
    >
      {tCode("resend")}
    </button>
  );
}

/** Before there is a code: what will happen, or that the letter did not go. */
function CodeIntro({
  email,
  code,
  onHaveCode,
}: {
  email: string;
  code: DeletionCodeState;
  onHaveCode: () => void;
}) {
  const t = useTranslations("account.security.deletion");
  const seconds = useCountdown(code.resendAt);

  return (
    <>
      <p className="text-[15px] text-ink-2 [overflow-wrap:anywhere]">
        {t("codeIntro", { email })}
      </p>
      {code.letter === "failed" && seconds > 0 && (
        <p className="text-danger-ink text-sm">
          {t("notSentWait", { time: formatCountdown(seconds) })}
        </p>
      )}
      <button
        aria-disabled={code.isSending}
        className="min-h-11 self-start text-[15px] underline underline-offset-4"
        onClick={onHaveCode}
        type="button"
      >
        {t("haveCode")}
      </button>
    </>
  );
}

/** The password, or the mailed code of an account without one. */
export function DeleteAccountProof({
  email,
  hasPassword,
  state,
}: {
  email: string;
  hasPassword: boolean;
  state: DeleteAccountState;
}) {
  const t = useTranslations("account.security.deletion");
  const tCode = useTranslations("auth.external.code");
  const tRoot = useTranslations();
  const { code, fieldErrors } = state;
  const introId = useId();

  if (hasPassword) {
    return (
      <>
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
          errorKey={fieldErrors.password}
          label={t("password")}
          name="currentPassword"
          onChange={(_, value) => state.changePassword(value)}
          value={state.password}
        />
      </>
    );
  }

  if (!hasCodeStep(code.letter)) {
    return (
      <CodeIntro code={code} email={email} onHaveCode={state.showCodeBoxes} />
    );
  }

  return (
    <>
      <p
        className="text-[15px] text-ink-2 [overflow-wrap:anywhere]"
        id={introId}
      >
        {code.letter === "sent" ? t("codeSent", { email }) : t("codeMaybe")}
      </p>
      <fieldset
        aria-describedby={introId}
        className="flex min-w-0 flex-col [&>div]:mt-0!"
        data-code-field
      >
        <legend className="mb-2 text-sm">{t("code")}</legend>
        <OtpInputs
          codeLength={CODE_LENGTH}
          digitLabel={(position) => tCode("digit", { number: position })}
          digits={code.digits}
          disabled={false}
          onComplete={ignoreComplete}
          setDigits={state.typeCode}
          status={fieldErrors.code ? "error" : "idle"}
        />
      </fieldset>
      {fieldErrors.code && (
        <p className="text-danger-ink text-sm" role="alert">
          {tRoot(fieldErrors.code)}
        </p>
      )}
      <Resend code={code} onResend={state.requestCode} />
    </>
  );
}
