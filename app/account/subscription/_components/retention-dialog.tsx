"use client";

import type { RefObject } from "react";
import {
  buildAcceptedLines,
  buildRefusedText,
} from "@/app/account/subscription/_lib/offer-texts";
import { ResponsiveDialog } from "@/components/projects/sheets/responsive-dialog";
import { useTranslations } from "@/lib/i18n/translate";
import { CancelDoneStage, CancelSurveyStage } from "./cancel-stages";
import type { CancelDialogData, CancelOffer } from "./manage-types";
import { RetentionChoice } from "./retention-choice";
import { RetentionFooter } from "./retention-footer";
import { useRetentionFlow } from "./use-retention-flow";

const CHOICE_WIDTH = "w-[min(720px,calc(100vw-2rem))]";
const RESULT_WIDTH = "w-[min(460px,calc(100vw-2rem))]";

/** The window that cancels a subscription when a discount can be offered. */
export function RetentionDialog({
  data,
  offer,
  onClose,
  returnFocusRef,
}: {
  data: CancelDialogData;
  offer: CancelOffer;
  onClose: () => void;
  returnFocusRef: RefObject<HTMLElement | null>;
}) {
  const t = useTranslations("account.subscription.discount");
  const tCancel = useTranslations("auth.subscription.manage.cancel");
  const flow = useRetentionFlow();
  const { stage, isLocked } = flow;

  const close = (): void => {
    if (isLocked) {
      return;
    }
    // The page behind changes only once the window is closed.
    flow.refreshIfPending();
    onClose();
  };

  const titles = {
    choice: tCancel("confirmTitle"),
    accepted: t("acceptedTitle"),
    refused: t("refusedTitle"),
    no_answer: t("noAnswerTitle"),
    survey: tCancel("surveyTitle"),
    done: tCancel("doneTitle"),
  };
  const title = titles[stage.name];
  const hasFooter =
    stage.name === "accepted" ||
    stage.name === "refused" ||
    stage.name === "no_answer";
  const stageNews = stage.name === "choice" ? "" : title;
  const announcement = flow.isSlow ? t("slow") : stageNews;
  let lines: string[] = [];
  if (stage.name === "accepted") {
    lines = buildAcceptedLines(offer, stage.discount, t);
  } else if (stage.name === "refused") {
    lines = [
      buildRefusedText({
        subscription: stage.subscription,
        minorUnits: offer.minorUnits,
        now: new Date(),
        t,
      }),
    ];
  } else if (stage.name === "no_answer") {
    lines = [t("noAnswer")];
  }

  return (
    <ResponsiveDialog
      desktopClassName={stage.name === "choice" ? CHOICE_WIDTH : RESULT_WIDTH}
      footer={
        hasFooter ? (
          <RetentionFooter
            onClose={close}
            onRetry={flow.accept}
            stage={stage}
          />
        ) : undefined
      }
      isLocked={isLocked}
      onClose={close}
      returnFocusRef={returnFocusRef}
      title={title}
    >
      <div className="flex flex-col gap-3">
        {/* Always in the page, so that what comes into it is announced. */}
        <span aria-live="polite" className="sr-only">
          {announcement}
        </span>
        {stage.name === "choice" && (
          <RetentionChoice
            busy={stage.busy}
            data={data}
            hasCancelError={stage.hasCancelError}
            offer={offer}
            onAccept={flow.accept}
            onCancel={flow.cancel}
          />
        )}
        {lines.map((line) => (
          <p className="text-[15px] text-ink-2 leading-normal" key={line}>
            {line}
          </p>
        ))}
        {flow.isSlow && <p className="text-ink-3 text-sm">{t("slow")}</p>}
        {stage.name === "survey" && (
          <CancelSurveyStage
            hasHeading={false}
            isSubmitting={stage.isSubmitting}
            onSubmit={flow.submitSurvey}
          />
        )}
        {stage.name === "done" && (
          <CancelDoneStage
            data={data}
            hasHeading={false}
            onDone={close}
            outcome={flow.outcome}
          />
        )}
      </div>
    </ResponsiveDialog>
  );
}
