"use client";

import { useId } from "react";
import tu from "@/app/account/_components/top-up.module.css";
import styles from "@/components/api-docs/api-keys.module.css";
import { formatCurrency, majorToMinorUnits } from "@/lib/billing/money";
import { useTranslations } from "@/lib/i18n/translate";
import { LIMIT_PRESETS_MAJOR, type LimitChoice } from "../_lib/spend-limit";

type LimitOption = {
  key: string;
  label: string;
  next: LimitChoice;
  isOn: boolean;
};

type LimitFieldProps = {
  choice: LimitChoice;
  onChange: (choice: LimitChoice) => void;
  minorUnits: number;
  currencyCode: string;
  /** The text under the field when its value is refused. */
  errorText: string | null;
  /** Whether to show the line that says what happens at the limit. */
  hasHint?: boolean;
};

/**
 * The monthly limit: three preset amounts, an own amount and no limit, as a
 * group of radio buttons (arrow keys move inside it, Tab leaves it).
 */
export function LimitField({
  choice,
  onChange,
  minorUnits,
  currencyCode,
  errorText,
  hasHint = true,
}: LimitFieldProps) {
  const t = useTranslations("apiKeys.form");
  const groupName = useId();
  const errorId = useId();

  const formatPreset = (major: number): string =>
    formatCurrency(
      majorToMinorUnits(major, minorUnits),
      currencyCode,
      minorUnits
    );

  const options: LimitOption[] = [
    ...LIMIT_PRESETS_MAJOR.map(
      (major): LimitOption => ({
        key: `preset-${major}`,
        label: formatPreset(major),
        next: { kind: "preset", major },
        isOn: choice.kind === "preset" && choice.major === major,
      })
    ),
    {
      key: "custom",
      label: t("limitCustom"),
      next: choice.kind === "custom" ? choice : { kind: "custom", text: "" },
      isOn: choice.kind === "custom",
    },
    {
      key: "none",
      label: t("limitNone"),
      next: { kind: "none" },
      isOn: choice.kind === "none",
    },
  ];

  return (
    <fieldset className={styles.fieldset}>
      <legend className={tu.lbl}>{t("limitLabel")}</legend>
      <div className={styles.segmented}>
        {options.map((option) => (
          <label
            className={`${styles.segment} ${option.isOn ? styles.segmentOn : ""}`}
            key={option.key}
          >
            <input
              checked={option.isOn}
              className={styles.srOnly}
              name={groupName}
              onChange={() => onChange(option.next)}
              type="radio"
            />
            {option.label}
          </label>
        ))}
      </div>

      {choice.kind === "custom" && (
        <input
          aria-describedby={errorText ? errorId : undefined}
          aria-invalid={errorText ? true : undefined}
          aria-label={t("limitCustomAria")}
          autoComplete="off"
          className={`${styles.textInput} ${errorText ? styles.textInputError : ""}`}
          inputMode="decimal"
          onChange={(event) =>
            onChange({ kind: "custom", text: event.target.value })
          }
          placeholder={t("limitCustomPlaceholder")}
          type="text"
          value={choice.text}
        />
      )}

      {errorText ? (
        <p className={tu.errMsg} id={errorId} role="alert">
          {errorText}
        </p>
      ) : (
        hasHint && <p className={styles.hint}>{t("limitHint")}</p>
      )}
    </fieldset>
  );
}
