"use client";

import { BadgePercent } from "lucide-react";
import { useState } from "react";
import styles from "@/app/account/_components/manage.module.css";
import { pickCancelDoneKeys } from "@/app/account/subscription/_lib/cancel-texts";
import dash from "@/components/billing/dashboard.module.css";
import {
  CardIcon,
  CheckIcon,
  InfinityIcon,
  WarnIcon,
  XIcon,
} from "@/components/billing/icons";
import { useTranslations } from "@/lib/i18n/translate";
import { CANCELLATION_REASONS } from "@/lib/subscription/cancellation-reasons";
import type { CancelOutcome } from "@/server/modules/subscription/cancel-subscription";
import tu from "../../_components/top-up.module.css";
import type { CancelDialogData } from "./manage-types";

const SURVEY_OPTIONS = [
  { key: "tooExpensive", code: CANCELLATION_REASONS.TOO_EXPENSIVE },
  { key: "notUsingEnough", code: CANCELLATION_REASONS.NOT_USING_ENOUGH },
  { key: "missingFeatures", code: CANCELLATION_REASONS.MISSING_FEATURES },
  { key: "technicalIssues", code: CANCELLATION_REASONS.TECHNICAL_ISSUES },
  { key: "other", code: null },
] as const;

type CancelConfirmStageProps = {
  data: CancelDialogData;
  isSubmitting: boolean;
  hasError: boolean;
  onKeep: () => void;
  onConfirm: () => void;
};

export function CancelConfirmStage({
  data,
  isSubmitting,
  hasError,
  onKeep,
  onConfirm,
}: CancelConfirmStageProps) {
  const t = useTranslations("auth.subscription.manage.cancel");
  const tManage = useTranslations("auth.subscription.manage");

  return (
    <>
      <div className={tu.head}>
        <h3 className={tu.title}>{t("confirmTitle")}</h3>
        <button
          aria-label={tManage("closeAria")}
          className={tu.close}
          disabled={isSubmitting}
          onClick={onKeep}
          type="button"
        >
          <XIcon height={14} width={14} />
        </button>
      </div>

      <div className={styles.conseq}>
        {data.isPeriodOver ? (
          <div className={`${styles.conseqRow} ${styles.conseqWarn}`}>
            <WarnIcon />
            <span>{t("rowAccessEnded", { date: data.dateFull })}</span>
          </div>
        ) : (
          <div className={styles.conseqRow}>
            <CheckIcon />
            <span>{t("rowAccess", { date: data.dateFull })}</span>
          </div>
        )}
        <div className={`${styles.conseqRow} ${styles.conseqWarn}`}>
          <WarnIcon />
          <span>
            {data.isPeriodOver
              ? t("rowBurnEnded", { amount: data.subAmount })
              : t("rowBurn", {
                  amount: data.subAmount,
                  date: data.dateShort,
                })}
          </span>
        </div>
        {data.topupAmount !== null && (
          <div className={styles.conseqRow}>
            <InfinityIcon />
            <span>{t("rowTopup", { amount: data.topupAmount })}</span>
          </div>
        )}
        {data.discountText && (
          <div className={styles.conseqRow}>
            <BadgePercent aria-hidden />
            <span>{data.discountText}</span>
          </div>
        )}
        {data.cardMask && (
          <div className={styles.conseqRow}>
            <CardIcon />
            <span>{t("rowCard", { card: data.cardMask })}</span>
          </div>
        )}
      </div>

      {hasError && <p className={styles.errMsg}>{t("error")}</p>}

      <div className={styles.actions}>
        <button
          className={`${dash.btn} ${dash.btnOutline} ${styles.actionWide}`}
          disabled={isSubmitting}
          onClick={onKeep}
          type="button"
        >
          {t("keep")}
        </button>
        <button
          className={`${dash.btn} ${dash.btnDanger} ${styles.actionGrow}`}
          disabled={isSubmitting}
          onClick={onConfirm}
          type="button"
        >
          {isSubmitting ? t("cancelling") : t("confirm")}
        </button>
      </div>

      <div className={tu.fine}>
        {data.isPeriodOver ? t("fineEnded") : t("fine")}
      </div>
    </>
  );
}

type CancelSurveyStageProps = {
  /** Off in a window that already has the title. */
  hasHeading?: boolean;
  /** The buttons stay focusable while the answer is sent. */
  isFocusKept?: boolean;
  isSubmitting: boolean;
  onSubmit: (reason: string | null, otherText: string) => void;
};

export function CancelSurveyStage({
  hasHeading = true,
  isFocusKept = false,
  isSubmitting,
  onSubmit,
}: CancelSurveyStageProps) {
  const t = useTranslations("auth.subscription.manage.cancel");
  const [selected, setSelected] = useState<number | null>(null);
  const [otherText, setOtherText] = useState("");

  const selectedOption = selected === null ? null : SURVEY_OPTIONS[selected];
  const isOther = selectedOption !== null && selectedOption.code === null;

  return (
    <>
      {hasHeading && (
        <div className={tu.head}>
          <h3 className={tu.title}>{t("surveyTitle")}</h3>
        </div>
      )}
      {/* The note is pulled up to the heading; without one it would be cut. */}
      <p className={`${styles.surveyNote} ${hasHeading ? "" : "mt-0!"}`}>
        {t("surveyNote")}
      </p>

      <div className={styles.opts}>
        {SURVEY_OPTIONS.map((option, index) => (
          <button
            className={`${styles.opt} ${
              selected === index ? styles.optSelected : ""
            }`}
            key={option.key}
            onClick={() => setSelected(index)}
            type="button"
          >
            <span className={styles.radio} />
            {t(`reasons.${option.key}`)}
          </button>
        ))}
        {isOther && (
          <textarea
            className={styles.textarea}
            onChange={(event) => setOtherText(event.target.value)}
            placeholder={t("otherPlaceholder")}
            value={otherText}
          />
        )}
      </div>

      <div className={styles.actions}>
        <button
          aria-disabled={isFocusKept ? isSubmitting : undefined}
          className={`${dash.btn} ${dash.btnPrimary} ${styles.actionGrow} aria-disabled:opacity-60`}
          disabled={selectedOption === null || (isSubmitting && !isFocusKept)}
          onClick={() =>
            selectedOption && onSubmit(selectedOption.code, otherText)
          }
          type="button"
        >
          {t("send")}
        </button>
        <button
          aria-disabled={isFocusKept ? isSubmitting : undefined}
          className={`${dash.btn} ${dash.btnGhost} aria-disabled:opacity-60`}
          disabled={isSubmitting && !isFocusKept}
          onClick={() => onSubmit(null, "")}
          type="button"
        >
          {t("skip")}
        </button>
      </div>
    </>
  );
}

type CancelDoneStageProps = {
  /** Off in a window that already has the title. */
  hasHeading?: boolean;
  data: CancelDialogData;
  outcome: CancelOutcome | null;
  onDone: () => void;
};

export function CancelDoneStage({
  hasHeading = true,
  data,
  outcome,
  onDone,
}: CancelDoneStageProps) {
  const t = useTranslations("auth.subscription.manage.cancel");
  const { bodyKey, fineKey } = pickCancelDoneKeys({
    outcome,
    isPeriodOver: data.isPeriodOver,
    isRenewalOverdue: data.isRenewalOverdue,
    hasTopup: data.topupAmount !== null,
  });

  return (
    <div className={tu.result}>
      <div className={`${tu.orb} ${styles.orbCalm}`}>
        <CheckIcon />
      </div>
      {hasHeading && <h4 className={tu.resultTitle}>{t("doneTitle")}</h4>}
      <p className={tu.resultText}>
        {t(bodyKey, {
          date: data.dateFull,
          subAmount: data.subAmount,
          topupAmount: data.topupAmount ?? "",
        })}
      </p>
      <div className={tu.resultActions}>
        <button
          className={`${dash.btn} ${dash.btnPrimary} ${dash.btnFull}`}
          onClick={onDone}
          type="button"
        >
          {t("doneOk")}
        </button>
      </div>
      <div className={tu.fine}>{t(fineKey, { date: data.dateShort })}</div>
    </div>
  );
}
