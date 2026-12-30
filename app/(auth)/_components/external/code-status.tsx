import { Check, X } from "lucide-react";

import { useTranslations } from "@/lib/i18n/translate";

import type { CodeError } from "./code-step-logic";
import styles from "./external.module.css";

/** The line under the code: a hint, what went wrong, or that it was right. */
export function CodeStatus({
  id,
  error,
  isAccepted,
  service,
}: {
  id: string;
  error: CodeError | null;
  isAccepted: boolean;
  service: string;
}) {
  const t = useTranslations("auth.external");

  if (isAccepted) {
    return (
      <output className={styles.status} data-tone="success" id={id}>
        <Check aria-hidden="true" size={16} />
        <span>{t("code.accepted", { service })}</span>
      </output>
    );
  }
  if (error) {
    return (
      <p className={styles.status} data-tone="error" id={id} role="alert">
        <X aria-hidden="true" size={16} />
        <span>{error === "failed" ? t("failed") : t(`code.${error}`)}</span>
      </p>
    );
  }

  return (
    <p className={styles.status} id={id}>
      {t("code.validFor")}
    </p>
  );
}
