import { formatExactMoney } from "@/app/account/_lib/format-exact-money";
import { formatDayMonthShort } from "@/app/account/api-keys/_lib/format-key-dates";
import { resolveKeyStatus } from "@/app/account/api-keys/_lib/key-view";
import type { ApiKeyDto } from "@/client/shared/api/types";
import { MISSING_AMOUNT_TEXT } from "@/lib/billing/format-money";
import type { TranslateFn } from "@/lib/i18n/translate";

export type KeyRowData = {
  id: string;
  name: string;
  mask: string;
  /** The limit and expiry of a working key; why another one does not work. */
  details: string;
  /** This month's spend. */
  spentText: string;
};

const buildActiveDetails = (
  apiKey: ApiKeyDto,
  minorUnits: number,
  t: TranslateFn
): string => {
  const { spendLimit, expiresAt, answerErrorsAsText } = apiKey;
  const limit = spendLimit
    ? t("limit", {
        amount: formatExactMoney(
          spendLimit.amountMinor,
          spendLimit.currencyCode,
          minorUnits
        ),
      })
    : t("noLimit");

  return [
    limit,
    expiresAt ? t("expires", { date: formatDayMonthShort(expiresAt) }) : null,
    answerErrorsAsText ? t("answerErrors") : null,
  ]
    .filter(Boolean)
    .join(" · ");
};

const buildDetails = (
  apiKey: ApiKeyDto,
  minorUnits: number,
  t: TranslateFn
): string => {
  const status = resolveKeyStatus(apiKey);

  if (status === "active") {
    return buildActiveDetails(apiKey, minorUnits, t);
  }
  if (status === "revoked" && apiKey.revokedAt) {
    return t("revokedOn", { date: formatDayMonthShort(apiKey.revokedAt) });
  }
  if (status === "expired" && apiKey.expiresAt) {
    return t("expiredOn", { date: formatDayMonthShort(apiKey.expiresAt) });
  }

  return t("unavailableKey");
};

/** What a row of the key list says; `t` is scoped to `account.apiKeys`. */
export const buildKeyRow = (
  apiKey: ApiKeyDto,
  minorUnits: number,
  t: TranslateFn
): KeyRowData => {
  const spent = apiKey.spentThisMonth;

  return {
    id: apiKey.id,
    name: apiKey.name,
    mask: apiKey.displayKey,
    details: buildDetails(apiKey, minorUnits, t),
    spentText: spent
      ? formatExactMoney(spent.amountMinor, spent.currencyCode, minorUnits)
      : MISSING_AMOUNT_TEXT,
  };
};
