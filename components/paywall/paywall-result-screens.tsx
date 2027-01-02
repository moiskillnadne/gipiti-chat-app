import { Check, Info, TriangleAlert } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { MoneyFigure } from "@/app/account/_components/money-figure";
import { RUB_MINOR_UNITS } from "@/lib/billing/constants";
import { currencySymbol, splitMoney } from "@/lib/billing/money";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";
import { formatRuDayMonth } from "@/lib/utils/format-billing";
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from "./paywall-buttons";
import { formatRubBalance, formatRubPrice } from "./paywall-texts";
import type { PaywallView } from "./paywall-view";

type ViewOf<Name extends PaywallView["name"]> = Extract<
  PaywallView,
  { name: Name }
>;

function Result({
  tone,
  icon,
  title,
  children,
}: {
  tone: string;
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="flex shrink-0 flex-col items-center gap-3 py-2 text-center">
      <span
        aria-hidden="true"
        className={cn(
          "flex size-14 items-center justify-center rounded-full",
          tone
        )}
      >
        {icon}
      </span>
      <h3 className="font-medium text-[17px] text-ink">{title}</h3>
      <div className="flex flex-col items-center gap-2 text-[15px] text-ink-2 leading-[22px]">
        {children}
      </div>
    </div>
  );
}

export function PaywallProcessing({ view }: { view: ViewOf<"processing"> }) {
  const t = useTranslations("auth.subscription.balance.topup.processing");

  return (
    <Result
      icon={
        <span className="size-6 animate-spin rounded-full border-2 border-rule-strong border-t-ink" />
      }
      title={t("title")}
      tone="bg-card"
    >
      {view.amountMinor !== null && (
        <output>
          {t("body", { amount: formatRubPrice(view.amountMinor) })}
        </output>
      )}
    </Result>
  );
}

export function PaywallStopWaiting({ onPress }: { onPress: () => void }) {
  const t = useTranslations("auth.subscription.balance.topup.processing");

  return (
    <button className={OUTLINE_BUTTON} onClick={onPress} type="button">
      {t("stopWaiting")}
    </button>
  );
}

export function PaywallDeclined({ view }: { view: ViewOf<"declined"> }) {
  const t = useTranslations("paywall.payment.declined");

  return (
    <Result
      icon={<TriangleAlert className="size-6" />}
      title={t("title")}
      tone="bg-danger-soft text-danger-ink"
    >
      {view.amountMinor !== null && (
        <p role="alert">
          {t("body", { amount: formatRubPrice(view.amountMinor) })}
        </p>
      )}
    </Result>
  );
}

export function PaywallDeclinedActions({
  onRetry,
  onClose,
}: {
  onRetry: () => void;
  onClose: () => void;
}) {
  const t = useTranslations("paywall");

  return (
    <>
      <button className={PRIMARY_BUTTON} onClick={onRetry} type="button">
        {t("payment.declined.retry")}
      </button>
      <button className={OUTLINE_BUTTON} onClick={onClose} type="button">
        {t("close")}
      </button>
    </>
  );
}

/** The outcome is unknown: nothing here offers to pay again. */
export function PaywallUnconfirmed({ view }: { view: ViewOf<"unconfirmed"> }) {
  const t = useTranslations("auth.subscription.balance.topup.unconfirmed");

  return (
    <Result
      icon={<Info className="size-6" />}
      title={t("title")}
      tone="bg-warn-soft text-warn-ink"
    >
      <p>{t("advice")}</p>
      <p>
        {t("supportLead")}{" "}
        <Link
          className="underline underline-offset-[3px]"
          href="/legal/support"
        >
          {t("supportLink")}
        </Link>
        .
      </p>
      {view.hasRechecked && !view.isChecking && (
        <output>{t("stillPending")}</output>
      )}
    </Result>
  );
}

export function PaywallUnconfirmedActions({
  isChecking,
  onRecheck,
  onClose,
}: {
  isChecking: boolean;
  onRecheck: () => void;
  onClose: () => void;
}) {
  const t = useTranslations("auth.subscription.balance.topup.unconfirmed");

  return (
    <>
      {/* Not `disabled`: that would drop the focus to the body mid-check. */}
      <button
        aria-busy={isChecking}
        aria-disabled={isChecking}
        className={PRIMARY_BUTTON}
        onClick={isChecking ? undefined : onRecheck}
        type="button"
      >
        {isChecking ? t("checking") : t("recheck")}
      </button>
      <button className={OUTLINE_BUTTON} onClick={onClose} type="button">
        {t("close")}
      </button>
    </>
  );
}

export function PaywallSuccessScreen({
  view,
  hasQuestion,
  bonusMinor,
}: {
  view: ViewOf<"success">;
  hasQuestion: boolean;
  /** The bonus promised for a top-up; 0 adds no line. */
  bonusMinor: number;
}) {
  const t = useTranslations("paywall.payment.success");
  const tBonus = useTranslations("referralBonus");
  const isSubscription = view.kind === "subscription";
  const { whole, frac } = splitMoney(view.amountMinor, RUB_MINOR_UNITS);

  return (
    <Result
      icon={<Check className="size-6" />}
      title={isSubscription ? t("subscriptionTitle") : t("topupTitle")}
      tone="bg-success-soft text-success-ink"
    >
      {isSubscription && (
        <MoneyFigure
          // A round price shows no kopecks, as everywhere in the window.
          frac={Number(frac) === 0 ? "" : frac}
          sign="+"
          size="section"
          symbol={currencySymbol("RUB")}
          whole={whole}
        />
      )}
      <p>
        {[
          hasQuestion ? t("questionSaved") : null,
          view.balanceMinor === null
            ? null
            : t("balance", { amount: formatRubBalance(view.balanceMinor) }),
          view.nextChargeAt
            ? t("nextCharge", {
                date: formatRuDayMonth(new Date(view.nextChargeAt)),
              })
            : null,
          isSubscription ? null : t("topupKept"),
        ]
          .filter(Boolean)
          .join(" ")}
      </p>
      {bonusMinor > 0 && (
        <p>
          {tBonus("topupSuccess", {
            amount: `+${formatRubPrice(bonusMinor)}`,
          })}
        </p>
      )}
    </Result>
  );
}

export function PaywallSuccessActions({
  canGetAnswer,
  isElsewhere,
  onGetAnswer,
  onClose,
}: {
  canGetAnswer: boolean;
  /** A question waits in a chat that is not the open one. */
  isElsewhere: boolean;
  onGetAnswer: () => void;
  onClose: () => void;
}) {
  const t = useTranslations("paywall");

  if (canGetAnswer) {
    return (
      <>
        <button className={PRIMARY_BUTTON} onClick={onGetAnswer} type="button">
          {t("payment.success.getAnswer")}
        </button>
        <button className={OUTLINE_BUTTON} onClick={onClose} type="button">
          {t("close")}
        </button>
      </>
    );
  }

  return (
    <button className={PRIMARY_BUTTON} onClick={onClose} type="button">
      {isElsewhere ? t("close") : t("payment.success.backToChat")}
    </button>
  );
}
