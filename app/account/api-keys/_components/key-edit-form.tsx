"use client";

import { type FormEvent, useState } from "react";
import type { ApiKeyFormError } from "@/client/shared/api/api-key-error-message";
import type { ApiKeyDto } from "@/client/shared/api/types";
import styles from "@/components/api-docs/api-keys.module.css";
import dash from "@/components/billing/dashboard.module.css";
import { useTranslations } from "@/lib/i18n/translate";
import {
  EXISTING_KEY_EXPIRY_CHOICES,
  type ExpiryChoice,
  NEW_KEY_EXPIRY_CHOICES,
} from "../_lib/expiry";
import { formatDateFull } from "../_lib/format-key-dates";
import {
  buildUpdatePatch,
  isEmptyPatch,
  type KeyFormErrors,
} from "../_lib/key-form";
import { choiceFromLimitMinor, type LimitChoice } from "../_lib/spend-limit";
import { AnswerErrorsField } from "./answer-errors-field";
import { ExpiryField, NameField } from "./key-fields";
import { LimitField } from "./limit-field";
import { useKeyFormErrorTexts } from "./use-key-form-error-texts";
import { useUpdateApiKey } from "./use-update-api-key";

type KeyEditFormProps = {
  apiKey: ApiKeyDto;
  minorUnits: number;
  currencyCode: string;
  onClose: () => void;
};

/** Name, limit and expiry of an active key; saves only what changed. */
export function KeyEditForm({
  apiKey,
  minorUnits,
  currencyCode,
  onClose,
}: KeyEditFormProps) {
  const t = useTranslations("apiKeys.details");
  const [name, setName] = useState(apiKey.name);
  const [limit, setLimit] = useState<LimitChoice>(() =>
    choiceFromLimitMinor(apiKey.spendLimit?.amountMinor ?? null, minorUnits)
  );
  const [expiry, setExpiry] = useState<ExpiryChoice>(
    apiKey.expiresAt ? "keep" : "never"
  );
  const [shouldAnswerErrorsAsText, setShouldAnswerErrorsAsText] = useState(
    apiKey.answerErrorsAsText
  );
  const [localErrors, setLocalErrors] = useState<KeyFormErrors>({});
  const [serverError, setServerError] = useState<ApiKeyFormError | null>(null);
  const { isSaving, update } = useUpdateApiKey();
  const texts = useKeyFormErrorTexts(localErrors, serverError, {
    minorUnits,
    currencyCode,
  });

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSaving) {
      return;
    }
    const build = buildUpdatePatch(
      {
        name: apiKey.name,
        spendLimitMinor: apiKey.spendLimit?.amountMinor ?? null,
        expiresAt: apiKey.expiresAt,
        answerErrorsAsText: apiKey.answerErrorsAsText,
      },
      { name, limit, expiry, shouldAnswerErrorsAsText },
      { minorUnits, now: new Date() }
    );
    setServerError(null);
    if (!build.isValid) {
      setLocalErrors(build.errors);
      return;
    }
    setLocalErrors({});
    if (isEmptyPatch(build.patch)) {
      onClose();
      return;
    }

    const result = await update(apiKey.id, build.patch);
    if (result.kind === "updated") {
      onClose();
      return;
    }
    setServerError(result.error);
  };

  return (
    <form className={styles.form} noValidate onSubmit={handleSubmit}>
      <NameField errorText={texts.name} onChange={setName} value={name} />
      <LimitField
        choice={limit}
        currencyCode={currencyCode}
        errorText={texts.limit}
        hasHint={false}
        minorUnits={minorUnits}
        onChange={setLimit}
      />
      <div className={styles.twoColumns}>
        <ExpiryField
          choices={
            apiKey.expiresAt
              ? EXISTING_KEY_EXPIRY_CHOICES
              : NEW_KEY_EXPIRY_CHOICES
          }
          errorText={texts.expiry}
          onChange={setExpiry}
          value={expiry}
        />
        <div className={styles.field}>
          <span className={styles.hint}>{t("expiresLabel")}</span>
          <div className={styles.expiryReadout}>
            {apiKey.expiresAt ? (
              <span>{formatDateFull(apiKey.expiresAt)}</span>
            ) : (
              <span>{t("notExpires")}</span>
            )}
          </div>
        </div>
      </div>
      <AnswerErrorsField
        isChecked={shouldAnswerErrorsAsText}
        onChange={setShouldAnswerErrorsAsText}
      />

      {texts.form && (
        <p className={styles.formError} role="alert">
          {texts.form}
        </p>
      )}

      <div className={styles.dialogActions}>
        <button
          className={`${dash.btn} ${dash.btnOutline}`}
          disabled={isSaving}
          onClick={onClose}
          type="button"
        >
          {t("cancel")}
        </button>
        <button
          className={`${dash.btn} ${dash.btnPrimary}`}
          disabled={isSaving}
          type="submit"
        >
          {isSaving ? t("saving") : t("save")}
        </button>
      </div>
    </form>
  );
}
