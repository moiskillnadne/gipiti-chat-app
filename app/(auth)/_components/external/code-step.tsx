"use client";

import Link from "next/link";
import { useId } from "react";

import { useTranslations } from "@/lib/i18n/translate";

import { CodeField } from "./code-field";
import { CodeStatus } from "./code-status";
import { CODE_LENGTH, formatCountdown } from "./code-step-logic";
import styles from "./external.module.css";
import { type CodeStepInput, useCodeStep } from "./use-code-step";

type CodeStepProps = CodeStepInput & {
  /** An address the person typed can be changed; a service's cannot. */
  onChangeEmail?: () => void;
  /** The app's trip offers no way into the website. */
  isApp?: boolean;
};

export function CodeStep({
  onChangeEmail,
  isApp = false,
  ...input
}: CodeStepProps) {
  const t = useTranslations("auth.external");
  const statusId = useId();
  const {
    code,
    changeCode,
    error,
    busy,
    isAccepted,
    isCodeRejected,
    canResend,
    seconds,
    inputRef,
    formRef,
    submit,
    resend,
  } = useCodeStep(input);
  const service = t(`services.${input.provider}`);
  const isBusy = busy !== null;
  const tLogin = useTranslations("auth.login");
  // The way in that a stranger who spends the codes cannot lock.
  const isCodeSpent =
    error === "expired" ||
    error === "tooManyAttempts" ||
    error === "tooManyLetters";

  return (
    <>
      <form className={styles.form} noValidate onSubmit={submit} ref={formRef}>
        <div className={styles.codeGroup}>
          <CodeField
            describedBy={statusId}
            inputRef={inputRef}
            isBad={isCodeRejected}
            isReadOnly={isBusy}
            onChange={changeCode}
            // A phone keyboard would cover the warning.
            shouldAutoFocus={!input.needsWipeWarning}
            value={code}
          />
          <CodeStatus
            error={error}
            id={statusId}
            isAccepted={isAccepted}
            service={service}
          />
        </div>
        <button
          aria-busy={busy === "checking"}
          className={styles.submit}
          disabled={isBusy || isCodeRejected || code.length < CODE_LENGTH}
          type="submit"
        >
          {isAccepted && t("code.openingChat")}
          {!isAccepted &&
            (busy === "checking" ? t("code.checking") : t("code.submit"))}
        </button>
      </form>
      {!isAccepted && (seconds > 0 || canResend) && (
        <form className={styles.resend} onSubmit={resend}>
          {seconds > 0 ? (
            <span key="timer">
              {canResend &&
                t("code.resendIn", { time: formatCountdown(seconds) })}
            </span>
          ) : (
            <>
              <span key="question">{t("code.noLetter")}</span>
              <button className={styles.link} disabled={isBusy} type="submit">
                {busy === "resending" ? t("email.sending") : t("code.resend")}
              </button>
            </>
          )}
        </form>
      )}
      {isCodeSpent && !isApp && (
        <Link className={styles.link} href="/forgot-password">
          {tLogin("forgotPasswordLink")}
        </Link>
      )}
      {!isAccepted &&
        (onChangeEmail ? (
          <button
            className={styles.link}
            key="email"
            onClick={onChangeEmail}
            type="button"
          >
            {t("code.changeEmail")}
          </button>
        ) : (
          !isApp && (
            <Link className={styles.link} href="/login" key="password">
              {t("code.signInByPassword")}
            </Link>
          )
        ))}
    </>
  );
}
