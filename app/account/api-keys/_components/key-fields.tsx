"use client";

import { useId } from "react";
import tu from "@/app/account/_components/top-up.module.css";
import styles from "@/components/api-docs/api-keys.module.css";
import { useTranslations } from "@/lib/i18n/translate";
import type { ExpiryChoice } from "../_lib/expiry";
import { MAX_KEY_NAME_LENGTH } from "../_lib/key-form";

type FieldErrorProps = { id: string; text: string | null };

function FieldError({ id, text }: FieldErrorProps) {
  if (!text) {
    return null;
  }

  return (
    <p className={tu.errMsg} id={id} role="alert">
      {text}
    </p>
  );
}

type NameFieldProps = {
  value: string;
  onChange: (value: string) => void;
  errorText: string | null;
};

export function NameField({ value, onChange, errorText }: NameFieldProps) {
  const t = useTranslations("apiKeys.form");
  const inputId = useId();
  const errorId = useId();

  return (
    <div className={styles.field}>
      <label className={tu.lbl} htmlFor={inputId}>
        {t("nameLabel")}
      </label>
      <input
        aria-describedby={errorText ? errorId : undefined}
        aria-invalid={errorText ? true : undefined}
        autoComplete="off"
        className={`${styles.textInput} ${errorText ? styles.textInputError : ""}`}
        id={inputId}
        maxLength={MAX_KEY_NAME_LENGTH}
        name="name"
        onChange={(event) => onChange(event.target.value)}
        placeholder={t("namePlaceholder")}
        type="text"
        value={value}
      />
      <FieldError id={errorId} text={errorText} />
    </div>
  );
}

const EXPIRY_LABEL_KEYS: Record<ExpiryChoice, string> = {
  keep: "expiryKeep",
  never: "expiryNever",
  days30: "expiryDays30",
  days90: "expiryDays90",
  year1: "expiryYear1",
};

type ExpiryFieldProps = {
  value: ExpiryChoice;
  choices: readonly ExpiryChoice[];
  onChange: (value: ExpiryChoice) => void;
  errorText: string | null;
};

export function ExpiryField({
  value,
  choices,
  onChange,
  errorText,
}: ExpiryFieldProps) {
  const t = useTranslations("apiKeys.form");
  const selectId = useId();
  const errorId = useId();

  return (
    <div className={styles.field}>
      <label className={tu.lbl} htmlFor={selectId}>
        {t("expiryLabel")}
      </label>
      <select
        aria-describedby={errorText ? errorId : undefined}
        className={styles.select}
        id={selectId}
        name="expiry"
        onChange={(event) => onChange(event.target.value as ExpiryChoice)}
        value={value}
      >
        {choices.map((choice) => (
          <option key={choice} value={choice}>
            {t(EXPIRY_LABEL_KEYS[choice])}
          </option>
        ))}
      </select>
      <FieldError id={errorId} text={errorText} />
    </div>
  );
}

type PasswordFieldProps = {
  value: string;
  onChange: (value: string) => void;
  errorText: string | null;
};

export function PasswordField({
  value,
  onChange,
  errorText,
}: PasswordFieldProps) {
  const t = useTranslations("apiKeys.form");
  const inputId = useId();
  const errorId = useId();

  return (
    <div className={styles.field}>
      <label className={tu.lbl} htmlFor={inputId}>
        {t("passwordLabel")}
      </label>
      {/* ym-disable-keys: Webvisor must not record a password */}
      <input
        aria-describedby={errorText ? errorId : undefined}
        aria-invalid={errorText ? true : undefined}
        autoComplete="current-password"
        className={`ym-disable-keys ${styles.textInput} ${errorText ? styles.textInputError : ""}`}
        id={inputId}
        name="password"
        onChange={(event) => onChange(event.target.value)}
        type="password"
        value={value}
      />
      {errorText ? (
        <FieldError id={errorId} text={errorText} />
      ) : (
        <p className={styles.hint}>{t("passwordHint")}</p>
      )}
    </div>
  );
}
