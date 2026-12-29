"use client";

import Link from "next/link";
import { type FormEvent, useState } from "react";
import tu from "@/app/account/_components/top-up.module.css";
import type { ApiKeyFormError } from "@/client/shared/api/api-key-error-message";
import { DOMAIN_API_ERROR_MESSAGE_KEYS } from "@/client/shared/api/domain-error-keys";
import type { CreatedApiKeyDto } from "@/client/shared/api/types";
import styles from "@/components/api-docs/api-keys.module.css";
import dash from "@/components/billing/dashboard.module.css";
import { ACCOUNT_SECURITY_PATH } from "@/lib/auth/external-sign-in-paths";
import { useTranslations } from "@/lib/i18n/translate";
import { type ExpiryChoice, NEW_KEY_EXPIRY_CHOICES } from "../_lib/expiry";
import { buildCreateRequest, type KeyFormErrors } from "../_lib/key-form";
import { DEFAULT_LIMIT_CHOICE, type LimitChoice } from "../_lib/spend-limit";
import { AnswerErrorsField } from "./answer-errors-field";
import { KeyDialogFrame } from "./key-dialog-frame";
import { ExpiryField, NameField, PasswordField } from "./key-fields";
import { LimitField } from "./limit-field";
import { useCreateApiKey } from "./use-create-api-key";
import { useKeyFormErrorTexts } from "./use-key-form-error-texts";

type CreateKeyDialogProps = {
  /** The account's email, for a password manager to pair the password with. */
  email: string | null;
  minorUnits: number;
  currencyCode: string;
  onCreated: (created: CreatedApiKeyDto) => void;
  onClose: () => void;
};

/** The "new key" form: name, monthly limit, expiry and the account password. */
export function CreateKeyDialog({
  email,
  minorUnits,
  currencyCode,
  onCreated,
  onClose,
}: CreateKeyDialogProps) {
  const t = useTranslations("apiKeys.create");
  const tSecurity = useTranslations("account.security");
  const tKeys = useTranslations("apiKeys");
  const [name, setName] = useState("");
  const [limit, setLimit] = useState<LimitChoice>(DEFAULT_LIMIT_CHOICE);
  const [expiry, setExpiry] = useState<ExpiryChoice>("never");
  const [shouldAnswerErrorsAsText, setShouldAnswerErrorsAsText] =
    useState(false);
  const [password, setPassword] = useState("");
  const [localErrors, setLocalErrors] = useState<KeyFormErrors>({});
  const [serverError, setServerError] = useState<ApiKeyFormError | null>(null);
  const { isSubmitting, create } = useCreateApiKey();

  const texts = useKeyFormErrorTexts(localErrors, serverError, {
    minorUnits,
    currencyCode,
  });

  const isPasswordNotSet =
    serverError?.message.key ===
    DOMAIN_API_ERROR_MESSAGE_KEYS.apiKeyPasswordNotSet;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    const build = buildCreateRequest(
      { name, limit, expiry, shouldAnswerErrorsAsText, password },
      { minorUnits, now: new Date() }
    );
    setServerError(null);
    if (!build.isValid) {
      setLocalErrors(build.errors);
      return;
    }
    setLocalErrors({});
    // The password leaves the form state now: it lives only in the request.
    setPassword("");

    const result = await create(build.request);
    if (result.kind === "created") {
      onCreated(result.created);
      return;
    }
    setServerError(result.error);
  };

  return (
    <KeyDialogFrame
      isCloseDisabled={isSubmitting}
      onOpenChange={onClose}
      title={t("title")}
    >
      <form className={styles.form} noValidate onSubmit={handleSubmit}>
        <NameField errorText={texts.name} onChange={setName} value={name} />
        <LimitField
          choice={limit}
          currencyCode={currencyCode}
          errorText={texts.limit}
          minorUnits={minorUnits}
          onChange={setLimit}
        />
        <ExpiryField
          choices={NEW_KEY_EXPIRY_CHOICES}
          errorText={texts.expiry}
          onChange={setExpiry}
          value={expiry}
        />
        <AnswerErrorsField
          isChecked={shouldAnswerErrorsAsText}
          onChange={setShouldAnswerErrorsAsText}
        />
        {email && (
          <input
            aria-hidden="true"
            autoComplete="username"
            className={styles.srOnly}
            name="username"
            readOnly
            tabIndex={-1}
            type="text"
            value={email}
          />
        )}
        <PasswordField
          errorText={texts.password}
          onChange={setPassword}
          value={password}
        />

        {texts.form && (
          <p className={styles.formError} role="alert">
            {isPasswordNotSet ? tKeys("passwordNotSet") : texts.form}
            {isPasswordNotSet && (
              <Link
                className="flex min-h-11 items-center font-medium underline"
                href={ACCOUNT_SECURITY_PATH}
              >
                {tSecurity("title")}
              </Link>
            )}
          </p>
        )}

        <button
          className={`${dash.btn} ${dash.btnPrimary} ${dash.btnFull}`}
          disabled={isSubmitting}
          type="submit"
        >
          {isSubmitting ? t("submitting") : t("submit")}
        </button>
        <div className={tu.fine}>{t("fine")}</div>
      </form>
    </KeyDialogFrame>
  );
}
