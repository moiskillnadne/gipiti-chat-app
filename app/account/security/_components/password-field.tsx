"use client";

import { PasswordInput } from "@/components/password-input";
import { useTranslations } from "@/lib/i18n/translate";
import {
  MAX_PASSWORD_LENGTH,
  type PasswordFieldName,
} from "../_lib/password-change";

/** `PasswordInput` with its own error and touch-sized controls. */
export function PasswordField({
  name,
  label,
  autoComplete,
  value,
  errorKey,
  onChange,
  showRequirements = false,
}: {
  name: PasswordFieldName;
  label: string;
  autoComplete: "current-password" | "new-password";
  value: string;
  errorKey: string | undefined;
  onChange: (name: PasswordFieldName, value: string) => void;
  showRequirements?: boolean;
}) {
  const t = useTranslations();
  const inputId = `account-${name}`;
  const errorId = `${inputId}-error`;

  return (
    <div className="[&_button]:-translate-y-1/2 flex flex-col [&_button]:right-0 [&_button]:flex [&_button]:size-11 [&_button]:items-center [&_button]:justify-center [&_input]:h-11 [&_input]:pr-12 [&_input]:text-base">
      <PasswordInput
        aria-describedby={errorKey ? errorId : undefined}
        aria-invalid={errorKey ? true : undefined}
        autoComplete={autoComplete}
        id={inputId}
        label={label}
        name={name}
        onChange={(event) =>
          onChange(name, event.target.value.slice(0, MAX_PASSWORD_LENGTH))
        }
        showRequirements={showRequirements}
        value={value}
      />
      {errorKey && (
        <p className="text-danger-ink text-sm" id={errorId} role="alert">
          {t(errorKey)}
        </p>
      )}
    </div>
  );
}
