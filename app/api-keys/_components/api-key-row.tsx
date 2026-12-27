"use client";

import { KeyStatusBadge } from "@/app/account/api-keys/_components/key-status-badge";
import {
  describeLastUsed,
  formatDayMonthShort,
  formatMonthName,
} from "@/app/account/api-keys/_lib/format-key-dates";
import {
  isKeyEditable,
  resolveKeyStatus,
} from "@/app/account/api-keys/_lib/key-view";
import { formatLastUsed } from "@/app/account/api-keys/_lib/last-used-text";
import type { ApiKeyDto } from "@/client/shared/api/types";
import styles from "@/components/api-docs/api-keys.module.css";
import { BanIcon, DotsIcon, KeyIcon } from "@/components/api-docs/key-icons";
import dash from "@/components/billing/dashboard.module.css";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { formatMoney } from "@/lib/billing/format-money";
import { useTranslations } from "@/lib/i18n/translate";

type ApiKeyRowProps = {
  apiKey: ApiKeyDto;
  minorUnits: number;
  now: Date;
  onOpenDetails: (keyId: string) => void;
  onRevoke: (keyId: string) => void;
};

type UsedCell = { value: string; label: string };

function useUsedCell(apiKey: ApiKeyDto, now: Date): UsedCell {
  const t = useTranslations("apiKeys.row");
  const tLastUsed = useTranslations("apiKeys.lastUsed");
  const status = resolveKeyStatus(apiKey);

  if (status === "revoked" && apiKey.revokedAt) {
    return {
      value: formatDayMonthShort(apiKey.revokedAt),
      label: t("revokedLabel"),
    };
  }
  if (status === "expired" && apiKey.expiresAt) {
    return {
      value: formatDayMonthShort(apiKey.expiresAt),
      label: t("expiredLabel"),
    };
  }
  const lastUsed = describeLastUsed(apiKey.lastUsedAt, now);

  return {
    value: formatLastUsed(lastUsed, tLastUsed, t("never")),
    label: lastUsed.kind === "never" ? t("neverUsed") : t("usedLabel"),
  };
}

/** One key of the list: name, masked key, last use, this month's spend, actions. */
export function ApiKeyRow({
  apiKey,
  minorUnits,
  now,
  onOpenDetails,
  onRevoke,
}: ApiKeyRowProps) {
  const t = useTranslations("apiKeys.row");
  const status = resolveKeyStatus(apiKey);
  const isEditable = isKeyEditable(apiKey);
  const usedCell = useUsedCell(apiKey, now);
  const month = formatMonthName(now);
  const spent = apiKey.spentThisMonth
    ? formatMoney(apiKey.spentThisMonth, minorUnits)
    : t("never");
  const spentLabel = apiKey.spendLimit
    ? t("limitOf", {
        limit: formatMoney(apiKey.spendLimit, minorUnits),
        month,
      })
    : t("noLimit", { month });
  const maskLine = [
    apiKey.displayKey,
    t("createdOn", { date: formatDayMonthShort(apiKey.createdAt) }),
    apiKey.expiresAt && isEditable
      ? t("expiresOn", { date: formatDayMonthShort(apiKey.expiresAt) })
      : null,
    apiKey.answerErrorsAsText && isEditable ? t("answerErrorsOn") : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <li className={`${styles.keyRow} ${isEditable ? "" : styles.keyRowOff}`}>
      <span className={styles.keyIcon}>
        {isEditable ? <KeyIcon /> : <BanIcon />}
      </span>

      <div className={styles.keyMain}>
        <div className={styles.keyName}>
          <span>{apiKey.name}</span>
          {status === "active" ? null : <KeyStatusBadge status={status} />}
        </div>
        <div className={styles.keyMask}>{maskLine}</div>
      </div>

      <div className={styles.cellList}>
        <div className={styles.cell}>
          <b>{usedCell.value}</b>
          <span>{usedCell.label}</span>
        </div>
        <div className={`${styles.cell} ${styles.cellAmount}`}>
          <b>{spent}</b>
          <span>{spentLabel}</span>
        </div>
      </div>

      <div className={`${styles.keyActions} ${styles.desktopOnly}`}>
        {isEditable ? (
          <>
            <button
              aria-label={t("editAria", { name: apiKey.name })}
              className={`${dash.btn} ${dash.btnGhost} ${dash.btnSm}`}
              onClick={() => onOpenDetails(apiKey.id)}
              type="button"
            >
              {t("edit")}
            </button>
            <button
              aria-label={t("revokeAria", { name: apiKey.name })}
              className={`${dash.btn} ${dash.btnGhost} ${dash.btnSm} ${styles.dangerText}`}
              onClick={() => onRevoke(apiKey.id)}
              type="button"
            >
              {t("revoke")}
            </button>
          </>
        ) : (
          <button
            aria-label={t("viewAria", { name: apiKey.name })}
            className={`${dash.btn} ${dash.btnGhost} ${dash.btnSm}`}
            onClick={() => onOpenDetails(apiKey.id)}
            type="button"
          >
            {t("view")}
          </button>
        )}
      </div>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            aria-label={t("menuLabel", { name: apiKey.name })}
            className={styles.menuButton}
            type="button"
          >
            <DotsIcon />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => onOpenDetails(apiKey.id)}>
            {isEditable ? t("edit") : t("view")}
          </DropdownMenuItem>
          {isEditable && (
            <DropdownMenuItem onSelect={() => onRevoke(apiKey.id)}>
              {t("revoke")}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}
