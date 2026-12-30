import type { RefObject } from "react";

import { useTranslations } from "@/lib/i18n/translate";

import { CODE_LENGTH, toCodeDigits } from "./code-step-logic";
import styles from "./external.module.css";

const PLACES = Array.from({ length: CODE_LENGTH }, (_, index) => ({
  id: `place-${index + 1}`,
  index,
}));

type CodeFieldProps = {
  inputRef: RefObject<HTMLInputElement>;
  value: string;
  onChange: (value: string) => void;
  isBad: boolean;
  isReadOnly: boolean;
  shouldAutoFocus: boolean;
  describedBy: string;
};

/** The six places of the code, typed into one field. */
export function CodeField({
  inputRef,
  value,
  onChange,
  isBad,
  isReadOnly,
  shouldAutoFocus,
  describedBy,
}: CodeFieldProps) {
  const t = useTranslations("auth.external.code");
  const activeIndex = Math.min(value.length, CODE_LENGTH - 1);

  return (
    <div className={styles.code} data-bad={isBad || undefined}>
      <input
        aria-describedby={describedBy}
        aria-invalid={isBad || undefined}
        aria-label={t("label")}
        autoComplete="one-time-code"
        autoFocus={shouldAutoFocus}
        className={`${styles.codeInput} ym-disable-keys`}
        inputMode="numeric"
        name="code"
        onChange={(event) => onChange(toCodeDigits(event.target.value))}
        readOnly={isReadOnly}
        ref={inputRef}
        type="text"
        value={value}
      />
      {PLACES.map(({ id, index }) => (
        <span
          aria-hidden="true"
          className={`${styles.cell} ym-hide-content`}
          data-active={index === activeIndex || undefined}
          data-filled={value[index] ? true : undefined}
          key={id}
        >
          {value[index]}
        </span>
      ))}
    </div>
  );
}
