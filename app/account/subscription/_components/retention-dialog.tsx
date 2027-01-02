"use client";

import { type RefObject, useLayoutEffect, useRef } from "react";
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
  const stageRef = useRef<HTMLDivElement>(null);
  const shownStageRef = useRef(stage.name);

  // What had the focus is gone with its stage: the new one takes it, and a
  // screen reader reads its title.
  useLayoutEffect(() => {
    if (shownStageRef.current !== stage.name) {
      shownStageRef.current = stage.name;
      stageRef.current?.focus();
    }
  }, [stage.name]);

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
      isFocusKept
      isLocked={isLocked}
      onClose={close}
      returnFocusRef={returnFocusRef}
      title={title}
    >
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset is for form fields */}
      <div
        aria-label={title}
        className="flex flex-col gap-3 outline-none"
        ref={stageRef}
        role="group"
        tabIndex={-1}
      >
        {/* Always in the page, so that what comes into it is announced. */}
        <span aria-live="polite" className="sr-only">
          {flow.isSlow ? t("slow") : ""}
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
            isFocusKept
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
