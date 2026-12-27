"use client";

import { useId } from "react";
import tu from "@/app/account/_components/top-up.module.css";
import styles from "@/components/api-docs/api-keys.module.css";
import { useTranslations } from "@/lib/i18n/translate";

type AnswerErrorsFieldProps = {
  isChecked: boolean;
  onChange: (isChecked: boolean) => void;
};

/**
 * The "errors as answer" option of a key: a refusal comes back to the client
 * as a normal model answer, for chat clients that do not show API errors.
 */
export function AnswerErrorsField({
  isChecked,
  onChange,
}: AnswerErrorsFieldProps) {
  const t = useTranslations("apiKeys.form");
  const inputId = useId();
  const hintId = useId();

  return (
    <div className={`${styles.field} ${styles.checkField}`}>
      <input
        aria-describedby={hintId}
        checked={isChecked}
        id={inputId}
        name="answerErrorsAsText"
        onChange={(event) => onChange(event.target.checked)}
        type="checkbox"
      />
      <label className={tu.lbl} htmlFor={inputId}>
        {t("answerErrorsLabel")}
      </label>
      <p className={styles.hint} id={hintId}>
        {t("answerErrorsHint")}
      </p>
    </div>
  );
}
