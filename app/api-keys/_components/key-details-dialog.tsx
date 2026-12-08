"use client";

import dash from "@/app/subscription/_components/dashboard.module.css";
import {
  formatMoney,
  formatMoneyOrDash,
} from "@/app/subscription/_lib/format-money";
import type { ApiKeyDto } from "@/client/shared/api/types";
import { useTranslations } from "@/lib/i18n/translate";
import {
  describeLastUsed,
  formatDateFull,
  formatNextMonthStart,
} from "../_lib/format-key-dates";
import {
  getLimitProgressPercent,
  isKeyEditable,
  resolveKeyStatus,
} from "../_lib/key-view";
import { formatLastUsed } from "../_lib/last-used-text";
import styles from "./api-keys.module.css";
import { KeyDialogFrame } from "./key-dialog-frame";
import { KeyEditForm } from "./key-edit-form";
import { KeyStatusBadge } from "./key-status-badge";

const FULL_PERCENT = 100;

type KeyDetailsDialogProps = {
  apiKey: ApiKeyDto;
  minorUnits: number;
  currencyCode: string;
  now: Date;
  onRevoke: () => void;
  onClose: () => void;
};

/** What a revoked, expired or unrecognised key shows instead of the form. */
function ReadOnlyNote({ apiKey }: { apiKey: ApiKeyDto }) {
  const t = useTranslations("apiKeys.details");
  const status = resolveKeyStatus(apiKey);

  if (status === "revoked" && apiKey.revokedAt) {
    return (
      <p className={styles.note}>
        {t("noteRevoked", { date: formatDateFull(apiKey.revokedAt) })}
      </p>
    );
  }
  if (status === "expired" && apiKey.expiresAt) {
    return (
      <p className={styles.note}>
        {t("noteExpired", { date: formatDateFull(apiKey.expiresAt) })}
      </p>
    );
  }

  return <p className={styles.note}>{t("noteUnknown")}</p>;
}

/** Everything about one key: what it spent, its settings, and how to revoke it. */
export function KeyDetailsDialog({
  apiKey,
  minorUnits,
  currencyCode,
  now,
  onRevoke,
  onClose,
}: KeyDetailsDialogProps) {
  const t = useTranslations("apiKeys.details");
  const tLastUsed = useTranslations("apiKeys.lastUsed");
  const tRow = useTranslations("apiKeys");
  const isEditable = isKeyEditable(apiKey);
  const progress = getLimitProgressPercent(apiKey);

  return (
    <KeyDialogFrame
      isWide
      onOpenChange={onClose}
      title={t("title", { name: apiKey.name })}
    >
      <div className={styles.statusLine}>
        <KeyStatusBadge status={resolveKeyStatus(apiKey)} />
        <span className={styles.keyMask}>
          {t("statusLine", {
            displayKey: apiKey.displayKey,
            date: formatDateFull(apiKey.createdAt),
          })}
        </span>
      </div>

      <div>
        <div className={styles.hint}>{t("monthLabel")}</div>
        <div className={styles.miniStats}>
          <div className={styles.miniStat}>
            <span className={styles.hint}>{t("spent")}</span>
            <b>{formatMoneyOrDash(apiKey.spentThisMonth, minorUnits)}</b>
          </div>
          <div className={styles.miniStat}>
            <span className={styles.hint}>{t("used")}</span>
            <b>
              {formatLastUsed(
                describeLastUsed(apiKey.lastUsedAt, now),
                tLastUsed,
                tRow("row.never")
              )}
            </b>
          </div>
        </div>
      </div>

      {progress !== null && apiKey.spendLimit && (
        <div>
          <div
            aria-valuemax={FULL_PERCENT}
            aria-valuemin={0}
            aria-valuenow={progress}
            className={`${styles.bar} ${progress >= FULL_PERCENT ? styles.barDanger : ""}`}
            role="progressbar"
          >
            <i style={{ width: `${progress}%` }} />
          </div>
          <div className={styles.barCaption}>
            <span>
              {t("limitOf", {
                spent: formatMoneyOrDash(apiKey.spentThisMonth, minorUnits),
                limit: formatMoney(apiKey.spendLimit, minorUnits),
              })}
            </span>
            <span>{t("limitRenews", { date: formatNextMonthStart(now) })}</span>
          </div>
        </div>
      )}

      <div className={styles.divider} />

      {isEditable ? (
        <>
          <KeyEditForm
            apiKey={apiKey}
            currencyCode={currencyCode}
            minorUnits={minorUnits}
            onClose={onClose}
          />
          <div className={styles.revokeStrip}>
            <div>
              <b>{t("revokeTitle")}</b>
              <span>{t("revokeText")}</span>
            </div>
            <button
              className={`${dash.btn} ${dash.btnDanger} ${dash.btnSm}`}
              onClick={onRevoke}
              type="button"
            >
              {t("revokeAction")}
            </button>
          </div>
        </>
      ) : (
        <>
          <ReadOnlyNote apiKey={apiKey} />
          <button
            className={`${dash.btn} ${dash.btnOutline} ${dash.btnFull}`}
            onClick={onClose}
            type="button"
          >
            {t("close")}
          </button>
        </>
      )}
    </KeyDialogFrame>
  );
}
