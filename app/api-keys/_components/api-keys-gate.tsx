"use client";

import Link from "next/link";
import tu from "@/app/account/_components/top-up.module.css";
import {
  BALANCE_PATH,
  MANAGE_SUBSCRIPTION_PATH,
  VERIFY_EMAIL_PATH,
} from "@/app/account/api-keys/_lib/paths";
import styles from "@/components/api-docs/api-keys.module.css";
import { CheckMarkIcon, LockIcon } from "@/components/api-docs/key-icons";
import dash from "@/components/billing/dashboard.module.css";
import { useTranslations } from "@/lib/i18n/translate";

type GateStepProps = {
  number: number;
  isDone: boolean;
  title: string;
  text: string;
  actionHref: string;
  actionLabel: string;
  isActionPrimary: boolean;
  /** A second way to do the same step (subscribe instead of top up). */
  secondaryAction?: { href: string; label: string };
};

function GateStep({
  number,
  isDone,
  title,
  text,
  actionHref,
  actionLabel,
  isActionPrimary,
  secondaryAction,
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
        <span className={styles.stepActions}>
          <Link
            className={`${dash.btn} ${dash.btnSm} ${
              isActionPrimary ? dash.btnPrimary : dash.btnOutline
            }`}
            href={actionHref}
          >
            {actionLabel}
          </Link>
          {secondaryAction && (
            <Link
              className={`${dash.btn} ${dash.btnSm} ${dash.btnOutline}`}
              href={secondaryAction.href}
            >
              {secondaryAction.label}
            </Link>
          )}
        </span>
      )}
    </li>
  );
}

type ApiKeysGateProps = {
  email: string | null;
  isEmailVerified: boolean;
  /** False when the account has paid less than the threshold. */
  isPaymentMet: boolean;
  /** Whether a top-up is possible for this user (decided by the page). */
  canTopUp: boolean;
  /** What is paid and what is needed, as the page formats them, e.g. "5 ₽". */
  paidText: string;
  requiredText: string;
  /** The balance as the page formats it, e.g. "0 ₽". */
  balanceText: string;
  hasBalance: boolean;
};

/** The screen before the three conditions of access are met. */
export function ApiKeysGate({
  email,
  isEmailVerified,
  isPaymentMet,
  canTopUp,
  paidText,
  requiredText,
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
      <p className={styles.stateText}>
        {t(canTopUp ? "text" : "textSubscriptionOnly", {
          required: requiredText,
        })}
      </p>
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
          actionHref={canTopUp ? BALANCE_PATH : MANAGE_SUBSCRIPTION_PATH}
          actionLabel={
            canTopUp ? t("paymentTopUpAction") : t("paymentSubscribeAction")
          }
          isActionPrimary
          isDone={isPaymentMet}
          number={2}
          secondaryAction={
            canTopUp
              ? {
                  href: MANAGE_SUBSCRIPTION_PATH,
                  label: t("paymentSubscribeAction"),
                }
              : undefined
          }
          text={
            isPaymentMet
              ? t("paymentDone", { paid: paidText })
              : t("paymentText", { paid: paidText, required: requiredText })
          }
          title={t("paymentTitle", { required: requiredText })}
        />
        <GateStep
          actionHref={BALANCE_PATH}
          actionLabel={t("balanceAction")}
          isActionPrimary={isPaymentMet}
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
