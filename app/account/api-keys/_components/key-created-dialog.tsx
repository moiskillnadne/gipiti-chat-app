"use client";

import { useId, useRef, useState } from "react";
import { toast } from "sonner";
import tu from "@/app/account/_components/top-up.module.css";
import styles from "@/components/api-docs/api-keys.module.css";
import { CopyButton } from "@/components/api-docs/copy-button";
import {
  CheckMarkIcon,
  CopyIcon,
  WarnTriangleIcon,
} from "@/components/api-docs/key-icons";
import { useCopyToClipboard } from "@/components/api-docs/use-copy-to-clipboard";
import dash from "@/components/billing/dashboard.module.css";
import { splitCodeSegments } from "@/lib/api-docs/split-code-segments";
import { useTranslations } from "@/lib/i18n/translate";
import { KeyDialogFrame } from "./key-dialog-frame";

const CONNECT_STEP_KEYS = ["step1", "step2", "step3"] as const;

type KeyCreatedDialogProps = {
  keyName: string;
  /** The full key. It lives in this component's props and nowhere else. */
  secret: string;
  baseUrl: string;
  onClose: () => void;
};

function ConnectSteps() {
  const t = useTranslations("apiKeys.created");

  return (
    <details className={styles.how}>
      <summary>{t("howTitle")}</summary>
      <ol className={styles.howSteps}>
        {CONNECT_STEP_KEYS.map((stepKey) => (
          <li key={stepKey}>
            {splitCodeSegments(t(stepKey)).map((segment) =>
              segment.isCode ? (
                <code key={segment.text}>{segment.text}</code>
              ) : (
                <span key={segment.text}>{segment.text}</span>
              )
            )}
          </li>
        ))}
      </ol>
    </details>
  );
}

/**
 * The one moment the full key is on screen. Closing it without having copied
 * it asks first; "I saved the key" closes at once.
 */
export function KeyCreatedDialog({
  keyName,
  secret,
  baseUrl,
  onClose,
}: KeyCreatedDialogProps) {
  const t = useTranslations("apiKeys.created");
  // The dialog's own box: the fallback copy works inside the modal.
  const secretBoxRef = useRef<HTMLDivElement>(null);
  const secretCopy = useCopyToClipboard(secretBoxRef);
  const baseUrlCopy = useCopyToClipboard(secretBoxRef);
  const [isConfirmingClose, setIsConfirmingClose] = useState(false);
  const confirmTitleId = useId();

  const handleCopySecret = async () => {
    const hasCopied = await secretCopy.copy(secret);
    if (!hasCopied) {
      toast.error(t("copyFailed"));
    }
  };

  const handleRequestClose = () => {
    if (secretCopy.hasEverCopied) {
      onClose();
      return;
    }
    setIsConfirmingClose(true);
  };

  return (
    <KeyDialogFrame
      lead={
        <span className={`${styles.orb} ${styles.orbOk}`}>
          <CheckMarkIcon />
        </span>
      }
      onOpenChange={handleRequestClose}
      title={t("title")}
    >
      <p className={styles.hint}>{t("text", { name: keyName })}</p>

      <div className={styles.secretBox} ref={secretBoxRef}>
        <div className={tu.lbl}>{t("secretLabel")}</div>
        <code className={styles.secret} translate="no">
          {secret}
        </code>
        <button
          className={`${dash.btn} ${dash.btnPrimary} ${dash.btnFull}`}
          onClick={handleCopySecret}
          type="button"
        >
          {secretCopy.isCopied ? (
            <span className={styles.iconLabel}>
              <CheckMarkIcon /> {t("copied")}
            </span>
          ) : (
            <span className={styles.iconLabel}>
              <CopyIcon /> {t("copy")}
            </span>
          )}
        </button>
      </div>

      <div className={styles.warning}>
        <WarnTriangleIcon />
        <span>{t("warning")}</span>
      </div>

      <div>
        <div className={tu.lbl}>{t("baseUrl")}</div>
        <div className={styles.fieldRow}>
          <span translate="no">{baseUrl}</span>
          <CopyButton
            copiedLabel={t("copied")}
            idleLabel={t("copy")}
            isCopied={baseUrlCopy.isCopied}
            onCopy={() => baseUrlCopy.copy(baseUrl)}
          />
        </div>
      </div>

      <ConnectSteps />

      {isConfirmingClose ? (
        <section aria-labelledby={confirmTitleId} className={styles.confirmBox}>
          <h3 id={confirmTitleId}>{t("confirmTitle")}</h3>
          <p>{t("confirmText")}</p>
          <div className={styles.dialogActions}>
            <button
              className={`${dash.btn} ${dash.btnOutline}`}
              onClick={() => setIsConfirmingClose(false)}
              type="button"
            >
              {t("back")}
            </button>
            <button
              className={`${dash.btn} ${dash.btnDanger}`}
              onClick={onClose}
              type="button"
            >
              {t("closeAnyway")}
            </button>
          </div>
        </section>
      ) : (
        <>
          <button
            className={`${dash.btn} ${dash.btnOutline} ${dash.btnFull}`}
            onClick={onClose}
            type="button"
          >
            {t("done")}
          </button>
          <div className={tu.fine}>{t("fine")}</div>
        </>
      )}
    </KeyDialogFrame>
  );
}
