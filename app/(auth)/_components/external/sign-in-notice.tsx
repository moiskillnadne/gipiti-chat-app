"use client";

import { Info, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";

import { useTranslations } from "@/lib/i18n/translate";

import styles from "./external.module.css";
import {
  SIGN_IN_NOTICE_PARAMS,
  type SignInNoticeData,
} from "./sign-in-notice-params";

const FAILURES = ["unavailable", "disposable_email"];

/**
 * Why a sign-in through a service did not happen. It takes its parameters out
 * of the address bar, without a reload.
 */
export function SignInNotice({ notice }: { notice: SignInNoticeData }) {
  const t = useTranslations("auth.external");
  // Kept: the page may render again without the parameters.
  const [{ code, provider }] = useState(notice);
  const service = provider ? t(`services.${provider}`) : "";
  const isFailure = FAILURES.includes(code);
  const Icon = isFailure ? TriangleAlert : Info;

  useEffect(() => {
    // A tick later: Next patches `history.replaceState` in an effect of the
    // router, which runs after this one. Called before that, the router would
    // keep the old address, break Back and bring the parameters back.
    const timer = setTimeout(() => {
      const url = new URL(window.location.href);
      for (const name of SIGN_IN_NOTICE_PARAMS) {
        url.searchParams.delete(name);
      }
      window.history.replaceState(null, "", url);
    }, 0);

    return () => clearTimeout(timer);
  }, []);

  return (
    <div
      className={`${styles.notice} ${isFailure ? styles.danger : styles.neutral}`}
      data-testid="sign-in-notice"
      role={isFailure ? "alert" : "status"}
    >
      <Icon aria-hidden="true" size={20} />
      <div>
        <p className={styles.noticeTitle}>
          {t(`result.${code}.title`, { service })}
        </p>
        <p>{t(`result.${code}.body`, { service })}</p>
      </div>
    </div>
  );
}
