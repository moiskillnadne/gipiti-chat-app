"use client";

import type { ApiKeyFormError } from "@/client/shared/api/api-key-error-message";
import { formatCurrency, majorToMinorUnits } from "@/lib/billing/money";
import { useTranslations } from "@/lib/i18n/translate";
import { type KeyFormErrors, MAX_KEY_NAME_LENGTH } from "../_lib/key-form";
import { MAX_CUSTOM_LIMIT_MAJOR } from "../_lib/spend-limit";

export type KeyFormErrorTexts = {
  name: string | null;
  limit: string | null;
  expiry: string | null;
  password: string | null;
  /** What is about the whole dialog rather than one field. */
  form: string | null;
};

/**
 * The texts for what is wrong with a key form: the checks the browser ran
 * itself (`localErrors`) and the API's refusal (`serverError`), each under the
 * field it is about. A local error wins over a refusal for the same field.
 */
export const useKeyFormErrorTexts = (
  localErrors: KeyFormErrors,
  serverError: ApiKeyFormError | null,
  { minorUnits, currencyCode }: { minorUnits: number; currencyCode: string }
): KeyFormErrorTexts => {
  const t = useTranslations("apiKeys.form.errors");
  const tErrors = useTranslations("errors");

  const serverText = (target: ApiKeyFormError["target"]): string | null =>
    serverError?.target === target
      ? tErrors(serverError.message.key, serverError.message.values)
      : null;

  const limitMaxText = formatCurrency(
    majorToMinorUnits(MAX_CUSTOM_LIMIT_MAJOR, minorUnits),
    currencyCode,
    minorUnits
  );

  const localLimitTexts = {
    empty: t("limitEmpty"),
    invalid: t("limitInvalid"),
    tooLarge: t("limitTooLarge", { max: limitMaxText }),
  } as const;

  const localNameText =
    localErrors.name === "required"
      ? t("nameRequired")
      : localErrors.name === "tooLong"
        ? t("nameTooLong", { max: MAX_KEY_NAME_LENGTH })
        : null;

  return {
    name: localNameText ?? serverText("name"),
    limit:
      (localErrors.limit ? localLimitTexts[localErrors.limit] : null) ??
      serverText("limit"),
    expiry: serverText("expiry"),
    password:
      (localErrors.password ? t("passwordRequired") : null) ??
      serverText("password"),
    form: serverText("form"),
  };
};
