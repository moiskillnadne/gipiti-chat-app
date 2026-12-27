import { Check, Lock } from "lucide-react";
import type { ReactNode } from "react";
import {
  MANAGE_SUBSCRIPTION_PATH,
  VERIFY_EMAIL_PATH,
} from "@/app/account/api-keys/_lib/paths";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";
import { ActionLink, TopUpAction } from "../../_components/access-links";

function GateStep({
  number,
  isDone,
  title,
  text,
  children,
}: {
  number: number;
  isDone: boolean;
  title: string;
  text: string;
  children: ReactNode;
}) {
  const t = useTranslations("apiKeys.gate");

  return (
    <li className="flex gap-3 border-rule border-t p-4">
      <span
        aria-hidden
        className={cn(
          "flex size-7 shrink-0 items-center justify-center rounded-full text-[13px]",
          isDone ? "bg-success-soft text-success-ink" : "bg-paper-2 text-ink-2"
        )}
      >
        {isDone ? <Check className="size-4" /> : <span>{number}</span>}
      </span>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
        <h3 className="font-medium text-[15px]">{title}</h3>
        <p className="text-ink-3 text-sm leading-[1.45] [overflow-wrap:anywhere]">
          {text}
        </p>
        <span className="sr-only">
          {isDone ? t("stepDone") : t("stepTodo")}
        </span>
        {!isDone && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {children}
          </div>
        )}
      </div>
    </li>
  );
}

/** The three conditions of access, for an account with no keys yet. */
export function KeysGate({
  email,
  isEmailVerified,
  isPaymentMet,
  canTopUp,
  paidText,
  requiredText,
  balanceText,
  hasBalance,
}: {
  email: string | null;
  isEmailVerified: boolean;
  isPaymentMet: boolean;
  canTopUp: boolean;
  paidText: string;
  requiredText: string;
  balanceText: string;
  hasBalance: boolean;
}) {
  const t = useTranslations("apiKeys.gate");
  const emailText = email ? t("emailText", { email }) : t("emailTextNoAddress");

  return (
    <section className="flex flex-col gap-2">
      <div className="overflow-hidden rounded-[16px] border border-rule bg-card">
        <div className="flex flex-col gap-2 p-4">
          <Lock aria-hidden className="size-6 text-ink-2" />
          <h2 className="font-medium text-[17px] leading-[1.35]">
            {t("title")}
          </h2>
          <p className="text-ink-2 text-sm leading-[1.5]">
            {t(canTopUp ? "text" : "textSubscriptionOnly", {
              required: requiredText,
            })}
          </p>
        </div>
        <ol>
          <GateStep
            isDone={isEmailVerified}
            number={1}
            text={isEmailVerified ? t("emailDone") : emailText}
            title={t("emailTitle")}
          >
            <ActionLink href={VERIFY_EMAIL_PATH} label={t("emailAction")} />
          </GateStep>
          <GateStep
            isDone={isPaymentMet}
            number={2}
            text={
              isPaymentMet
                ? t("paymentDone", { paid: paidText })
                : t("paymentText", { paid: paidText, required: requiredText })
            }
            title={t("paymentTitle", { required: requiredText })}
          >
            {canTopUp && (
              <TopUpAction isPrimary label={t("paymentTopUpAction")} />
            )}
            <ActionLink
              href={MANAGE_SUBSCRIPTION_PATH}
              isPrimary={!canTopUp}
              label={t("paymentSubscribeAction")}
            />
          </GateStep>
          <GateStep
            isDone={hasBalance}
            number={3}
            text={t(hasBalance ? "balanceDone" : "balanceText", {
              amount: balanceText,
            })}
            title={t("balanceTitle")}
          >
            {canTopUp && (
              <TopUpAction
                isPrimary={isPaymentMet}
                label={t("balanceAction")}
              />
            )}
          </GateStep>
        </ol>
      </div>
      <p className="px-4 text-[13px] text-ink-3 leading-[1.45]">{t("fine")}</p>
    </section>
  );
}

/** Shown for `disabled` and for an access state this page does not know. */
export function KeysUnavailable() {
  const t = useTranslations("apiKeys.gate");

  return (
    <section className="flex flex-col gap-2 rounded-[16px] border border-rule bg-card p-4">
      <h2 className="font-medium text-[17px]">{t("unavailableTitle")}</h2>
      <p className="text-ink-2 text-sm">{t("unavailableText")}</p>
    </section>
  );
}
