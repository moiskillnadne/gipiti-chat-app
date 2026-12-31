"use client";

import Link from "next/link";
import { useId } from "react";

import { useTranslations } from "@/lib/i18n/translate";
import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";

import { RegisterConsent } from "../register-consent";
import styles from "./external.module.css";
import { useEmailStep } from "./use-email-step";

/** For a person whose service gave no address. */
export function EmailStep(props: {
  provider: ExternalProviderId;
  initialEmail: string;
  shouldAutoFocus?: boolean;
  /** The app's trip offers no way into the website. */
  isApp?: boolean;
  onSent: (email: string, resendInSeconds: number) => void;
}) {
  const t = useTranslations("auth.external");
  const errorId = useId();
  const { email, changeEmail, error, isBusy, inputRef, submit } =
    useEmailStep(props);

  return (
    <>
      <form className={styles.form} noValidate onSubmit={submit}>
        <label className={styles.field}>
          {t("email.label")}
          <input
            aria-describedby={error ? errorId : undefined}
            aria-invalid={error?.key === "email.invalid" || undefined}
            autoComplete="email"
            autoFocus={props.shouldAutoFocus}
            className="ym-disable-keys"
            name="email"
            onChange={(event) => changeEmail(event.target.value)}
            placeholder={t("email.placeholder")}
            readOnly={isBusy}
            ref={inputRef}
            required
            type="email"
            value={email}
          />
        </label>
        <p className={styles.fieldError} id={errorId} role="alert">
          {error && t(error.key, "time" in error ? { time: error.time } : {})}
        </p>
        <button
          aria-busy={isBusy}
          className={styles.submit}
          disabled={isBusy}
          type="submit"
        >
          {isBusy ? t("email.sending") : t("email.submit")}
        </button>
      </form>
      <RegisterConsent
        className={styles.consent}
        intro={t("consent.email")}
        testId="sign-in-consent"
      />
      {!props.isApp && (
        <Link className={styles.link} href="/login">
          {t("email.backToLogin")}
        </Link>
      )}
    </>
  );
}
