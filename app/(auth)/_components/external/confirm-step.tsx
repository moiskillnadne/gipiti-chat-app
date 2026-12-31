"use client";

import Link from "next/link";
import { type FormEvent, useRef, useState } from "react";

import { confirmExternalSignIn } from "@/app/(auth)/external-sign-in-actions";
import { useTranslations } from "@/lib/i18n/translate";
import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";

import { readCodeResult } from "./code-step-logic";
import styles from "./external.module.css";
import { leaveToLogin } from "./leave-to-login";
import { WipeWarning } from "./wipe-warning";

/** The code was right; one more press finishes, the warning in sight. */
export function ConfirmStep({
  provider,
  needsWipeWarning,
  isApp = false,
}: {
  /** The app's trip offers no way into the website. */
  isApp?: boolean;
  provider: ExternalProviderId;
  needsWipeWarning: boolean;
}) {
  const t = useTranslations("auth.external");
  const [isBusy, setIsBusy] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const isLocked = useRef(false);

  const finish = async (): Promise<void> => {
    try {
      const outcome = readCodeResult(await confirmExternalSignIn());
      if (outcome.kind === "accepted" || outcome.kind === "return") {
        window.location.assign(outcome.redirectTo);
        return;
      }
      if (outcome.kind === "leave") {
        leaveToLogin(outcome.code, provider);
        return;
      }
    } catch {
      // Falls through to the message below.
    }
    setHasFailed(true);
    setIsBusy(false);
    isLocked.current = false;
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (isLocked.current) {
      return;
    }
    isLocked.current = true;
    setIsBusy(true);
    setHasFailed(false);
    finish();
  };

  return (
    <>
      <form className={styles.form} onSubmit={handleSubmit}>
        {needsWipeWarning && <WipeWarning moment="afterCode" />}
        {hasFailed && (
          <p className={styles.status} data-tone="error" role="alert">
            {t("failed")}
          </p>
        )}
        <button
          aria-busy={isBusy}
          className={styles.submit}
          disabled={isBusy}
          type="submit"
        >
          {isBusy ? t("code.checking") : t("wipeWarning.continue")}
        </button>
      </form>
      {/* The way to refuse: nothing has changed yet. */}
      {!isApp && (
        <Link className={styles.link} href="/login">
          {t("code.signInByPassword")}
        </Link>
      )}
    </>
  );
}
