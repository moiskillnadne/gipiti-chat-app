"use client";

import { track } from "@/client/shared/analytics/analytics";
import { RUB_MINOR_UNITS } from "@/lib/billing/constants";
import { majorToMinorUnits } from "@/lib/billing/money";
import { useTranslations } from "@/lib/i18n/translate";
import { PaywallEmailBonusRow } from "./paywall-email-bonus-row";
import {
  PaywallOfferActions,
  PaywallOfferCard,
  PaywallSubtitle,
} from "./paywall-offer-screen";
import {
  PaywallDeclined,
  PaywallDeclinedActions,
  PaywallProcessing,
  PaywallStopWaiting,
  PaywallSuccessActions,
  PaywallSuccessScreen,
  PaywallUnconfirmed,
  PaywallUnconfirmedActions,
} from "./paywall-result-screens";
import {
  getHeadingKind,
  isBalanceOver,
  readQuestionState,
} from "./paywall-rules";
import { PaywallShell } from "./paywall-shell";
import { buildHeading, formatRubPrice } from "./paywall-texts";
import {
  PaywallTopupActions,
  PaywallTopupFields,
} from "./paywall-topup-screen";
import type { PaywallOpening } from "./paywall-types";
import type { PaywallData } from "./use-paywall-data";
import { usePaywallPayments } from "./use-paywall-payments";

export type PaywallRootProps = {
  userId: string;
  data: PaywallData;
  opening: PaywallOpening | null;
  isOpen: boolean;
  /** The chat on screen, whose question may be sent again. */
  activeChatId: string | null;
  /** That chat's question with no answer yet. */
  waitingQuestionId: string | null;
  /** False: the user is busy, ask again. */
  onReopen: () => boolean;
  /** A recovered payment's result waits to be shown, or no longer does. */
  onResultWaiting: (isWaiting: boolean) => void;
  onClose: () => void;
  onGetAnswer: () => void;
};

/** What the heading speaks of: the balance, or what a tester asked to see. */
const readBalance = (
  data: PaywallData,
  opening: PaywallOpening | null
): { percent: number; totalMinor: number | null } => {
  const total = data.balance?.balance?.total.amountMinor;
  const preview = opening?.preview ?? null;
  if (preview === "empty") {
    return { percent: 100, totalMinor: 0 };
  }
  if (preview !== null) {
    return { percent: Number(preview), totalMinor: total ?? 0 };
  }

  return {
    percent: data.balance?.spend?.spentPercent ?? 0,
    totalMinor: total ?? null,
  };
};

/**
 * The window and the payments made in it. Loaded on demand, and kept once
 * loaded, whatever becomes of the account's eligibility.
 */
export function PaywallRoot({
  userId,
  data,
  opening,
  isOpen,
  activeChatId,
  waitingQuestionId,
  onReopen,
  onResultWaiting,
  onClose,
  onGetAnswer,
}: PaywallRootProps) {
  const t = useTranslations("paywall");
  const { paywall, offerState } = data;
  const offer = offerState.name === "ready" ? offerState.offer : null;
  const payments = usePaywallPayments({
    userId,
    paywall,
    priceMinor: offer?.price.amountMinor ?? null,
    isOpen,
    onPaid: data.refreshAfterPayment,
    onRecovered: onReopen,
    onResultWaiting,
  });
  const { view } = payments;

  const { percent, totalMinor } = readBalance(data, opening);
  const question = opening?.question ?? null;
  const { isElsewhere, isWaiting } = readQuestionState({
    question,
    activeChatId,
    waitingQuestionId,
  });
  const hasQuestion = isElsewhere || isWaiting;
  const trigger = opening?.trigger ?? "banner";
  const kind =
    totalMinor === null ? null : getHeadingKind({ trigger, totalMinor });
  const heading =
    kind === null || totalMinor === null
      ? { title: t("offer.name"), subtitle: null }
      : buildHeading({
          // A tester's look at a threshold stays that, whatever is left.
          kind:
            opening?.preview && opening.preview !== "empty" ? "spent" : kind,
          percent,
          totalMinor,
          hasQuestion,
        });

  /** The props every event of this opening carries; none in the preview. */
  const eventProps =
    opening && opening.preview === null && opening.showNumber > 0
      ? { trigger: opening.trigger, showNumber: opening.showNumber }
      : null;

  const trackCta = (cta: "subscribe" | "top_up" | "confirm_email"): void => {
    if (eventProps) {
      track("paywall_cta_clicked", {
        surface: "window",
        cta,
        ...eventProps,
      });
    }
  };

  /** The window goes away without the user having turned it down. */
  const leave = (): void => {
    payments.leave();
    onClose();
  };

  const close = (): void => {
    const isDismissed = view.name === "offer" || view.name === "topup";
    if (isDismissed && eventProps) {
      track("paywall_dismissed", eventProps);
    }
    leave();
  };

  const stopWaiting = (): void => {
    if (!payments.stopWaiting()) {
      payments.startOver();
      onClose();
    }
  };

  const canGetAnswer = trigger === "balance_empty" && isWaiting;
  const getAnswer = (): void => {
    close();
    onGetAnswer();
  };

  const isEmailBonusShown =
    view.name === "offer" &&
    offerState.name !== "failed" &&
    totalMinor !== null &&
    isBalanceOver(totalMinor) &&
    paywall?.isEmailBonusOffered === true;
  const topupMin = paywall?.topup
    ? formatRubPrice(
        majorToMinorUnits(payments.minAmountMajor, RUB_MINOR_UNITS)
      )
    : null;

  const titles = {
    offer: heading.title,
    topup: t("topup.title"),
    processing: t("heading.payment"),
    declined: t("heading.payment"),
    unconfirmed: t("heading.payment"),
    success: t("heading.payment"),
  } as const;
  const subtitle =
    offerState.name === "failed" && hasQuestion
      ? t("heading.questionSaved")
      : heading.subtitle;

  return (
    <PaywallShell
      footer={
        <>
          {view.name === "offer" && (
            <PaywallOfferActions
              error={view.error}
              isSubmitting={view.isSubmitting}
              offerState={offerState}
              onReload={data.reloadOffer}
              onSubscribe={() => {
                if (offer) {
                  trackCta("subscribe");
                  payments.subscribe(offer.code);
                }
              }}
              onTopup={() => {
                trackCta("top_up");
                payments.setLevel("topup");
              }}
              topupMin={topupMin}
            />
          )}
          {view.name === "topup" && (
            <PaywallTopupActions
              amount={payments.topupAmount}
              error={view.error}
              isSubmitting={view.isSubmitting}
              onSubmit={payments.submitTopup}
            />
          )}
          {view.name === "processing" && (
            <PaywallStopWaiting onPress={stopWaiting} />
          )}
          {view.name === "declined" && (
            <PaywallDeclinedActions
              onClose={close}
              onRetry={payments.retryDeclined}
            />
          )}
          {view.name === "unconfirmed" && (
            <PaywallUnconfirmedActions
              isChecking={view.isChecking}
              onClose={close}
              onRecheck={payments.recheck}
            />
          )}
          {view.name === "success" && (
            <PaywallSuccessActions
              canGetAnswer={canGetAnswer}
              isElsewhere={isElsewhere}
              onClose={close}
              onGetAnswer={getAnswer}
            />
          )}
        </>
      }
      isBackDisabled={view.name === "topup" && view.isSubmitting}
      isOpen={isOpen}
      onBack={view.name === "topup" ? () => payments.setLevel("offer") : null}
      onClose={close}
      screen={view.name}
      title={titles[view.name]}
    >
      {view.name === "offer" && (
        <>
          {subtitle && <PaywallSubtitle text={subtitle} />}
          {isEmailBonusShown && (
            <PaywallEmailBonusRow
              onLeave={leave}
              onPress={() => trackCta("confirm_email")}
            />
          )}
          <PaywallOfferCard
            hasFirstPaymentBonus={paywall?.hasFirstPaymentBonus ?? false}
            offerState={offerState}
          />
        </>
      )}
      {view.name === "topup" && (
        <PaywallTopupFields
          amount={payments.topupAmount}
          bonusMinor={payments.bonusQuoteMinor}
          minAmountMajor={payments.minAmountMajor}
        />
      )}
      {view.name === "processing" && <PaywallProcessing view={view} />}
      {view.name === "declined" && <PaywallDeclined view={view} />}
      {view.name === "unconfirmed" && <PaywallUnconfirmed view={view} />}
      {view.name === "success" && (
        <PaywallSuccessScreen
          bonusMinor={view.kind === "topup" ? payments.bonusPromisedMinor : 0}
          hasQuestion={hasQuestion}
          view={view}
        />
      )}
    </PaywallShell>
  );
}
