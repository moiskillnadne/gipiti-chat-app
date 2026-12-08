"use client";

import Link from "next/link";
import dash from "@/app/subscription/_components/dashboard.module.css";
import tu from "@/app/subscription/_components/top-up.module.css";
import { useTranslations } from "@/lib/i18n/translate";
import {
  BALANCE_PATH,
  MANAGE_SUBSCRIPTION_PATH,
  VERIFY_EMAIL_PATH,
} from "../_lib/paths";
import styles from "./api-keys.module.css";
import { CheckMarkIcon, LockIcon } from "./key-icons";

type GateStepProps = {
  number: number;
  isDone: boolean;
  title: string;
  text: string;
  actionHref: string;
  actionLabel: string;
  isActionPrimary: boolean;
};

function GateStep({
  number,
  isDone,
  title,
  text,
  actionHref,
  actionLabel,
  isActionPrimary,
}: GateStepProps) {
  const t = useTranslations("apiKeys.gate");

  return (
    <li className={`${styles.step} ${isDone ? styles.stepDone : ""}`}>
      <span className={styles.stepNum}>
        {isDone ? <CheckMarkIcon /> : <span>{number}</span>}
      </span>
      <div>
        <b className={styles.stepTitle}>{title}</b>
        <span className={styles.stepText}>{text}</span>
        <span className={styles.srOnly}>
          {isDone ? t("stepDone") : t("stepTodo")}
        </span>
      </div>
      {isDone ? null : (
        <Link
          className={`${dash.btn} ${dash.btnSm} ${
            isActionPrimary ? dash.btnPrimary : dash.btnOutline
          }`}
          href={actionHref}
        >
          {actionLabel}
        </Link>
      )}
    </li>
  );
}

type ApiKeysGateProps = {
  email: string | null;
  isEmailVerified: boolean;
  /** False when the access state says the account holds no subscription. */
  hasSubscription: boolean;
  /** The balance as the page formats it, e.g. "0 ₽". */
  balanceText: string;
  hasBalance: boolean;
};

/** The screen before the three conditions of access are met. */
export function ApiKeysGate({
  email,
  isEmailVerified,
  hasSubscription,
  balanceText,
  hasBalance,
}: ApiKeysGateProps) {
  const t = useTranslations("apiKeys.gate");

  return (
    <section className={styles.stateCard}>
      <span className={styles.orb}>
        <LockIcon />
      </span>
      <h2>{t("title")}</h2>
      <p className={styles.stateText}>{t("text")}</p>
      <ol className={styles.steps}>
        <GateStep
          actionHref={VERIFY_EMAIL_PATH}
          actionLabel={t("emailAction")}
          isActionPrimary={false}
          isDone={isEmailVerified}
          number={1}
          text={
            isEmailVerified
              ? t("emailDone")
              : email
                ? t("emailText", { email })
                : t("emailTextNoAddress")
          }
          title={t("emailTitle")}
        />
        <GateStep
          actionHref={MANAGE_SUBSCRIPTION_PATH}
          actionLabel={t("subscriptionAction")}
          isActionPrimary
          isDone={hasSubscription}
          number={2}
          text={hasSubscription ? t("subscriptionDone") : t("subscriptionText")}
          title={t("subscriptionTitle")}
        />
        <GateStep
          actionHref={BALANCE_PATH}
          actionLabel={t("balanceAction")}
          isActionPrimary={hasSubscription}
          isDone={hasBalance}
          number={3}
          text={
            hasBalance
              ? t("balanceDone", { amount: balanceText })
              : t("balanceText", { amount: balanceText })
          }
          title={t("balanceTitle")}
        />
      </ol>
      <div className={tu.fine}>{t("fine")}</div>
    </section>
  );
}

/** Shown for `disabled` and for an access state this page does not know. */
export function ApiKeysUnavailable() {
  const t = useTranslations("apiKeys.gate");

  return (
    <section className={styles.stateCard}>
      <span className={styles.orb}>
        <LockIcon />
      </span>
      <h2>{t("unavailableTitle")}</h2>
      <p className={styles.stateText}>{t("unavailableText")}</p>
    </section>
  );
}
