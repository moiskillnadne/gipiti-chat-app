import { formatCurrency } from "@/lib/billing/money";
import { API_KEY_REVOCATION_REASONS } from "@/server/modules/api-keys/policy";

/**
 * The reasons a request is refused, as text for the person behind the client.
 * Each text is a Russian part and an English part: an error body joins them
 * with " / " (as the table in `errors.ts` does) and a refusal answered as a
 * model answer puts a blank line between them. A text never carries request
 * content or the key's name, only the numbers passed in.
 */
export type BilingualText = { ru: string; en: string };

const SITE_URL = "https://gipiti.ru";
export const TOP_UP_URL = `${SITE_URL}/subscription`;
export const API_KEYS_URL = `${SITE_URL}/api-keys`;
export const VERIFY_EMAIL_URL = `${SITE_URL}/subscription/verify-email`;

/** The text of an error body: "Russian / English". */
export const toErrorMessage = ({ ru, en }: BilingualText): string =>
  `${ru} / ${en}`;

/** The text of a refusal answered as a model answer: Russian, blank line, English. */
export const toAnswerText = ({ ru, en }: BilingualText): string =>
  `${ru}\n\n${en}`;

export type MoneyFormat = { currencyCode: string; minorUnits: number };

const formatMoney = (amountMinor: number, format: MoneyFormat): string =>
  formatCurrency(amountMinor, format.currencyCode, format.minorUnits);

/** `balanceMinor` may be negative (API debt); null when it is not known. */
export const buildInsufficientBalanceText = ({
  balanceMinor,
  format,
}: {
  balanceMinor: number | null;
  format: MoneyFormat;
}): BilingualText => {
  const hasBalance = balanceMinor !== null;
  const balanceText = hasBalance ? formatMoney(balanceMinor, format) : "";

  return {
    ru: `Недостаточно средств на балансе GIPITI${
      hasBalance ? ` (сейчас: ${balanceText})` : ""
    }. Пополните баланс или оформите подписку: ${TOP_UP_URL}`,
    en: `Insufficient GIPITI balance${
      hasBalance ? ` (now: ${balanceText})` : ""
    }. Top up or subscribe: ${TOP_UP_URL}`,
  };
};

/** `limitMinor` is the key's monthly limit; null when it is not known. */
export const buildKeySpendLimitText = ({
  limitMinor,
  format,
}: {
  limitMinor: number | null;
  format: MoneyFormat;
}): BilingualText => {
  const hasLimit = limitMinor !== null;
  const limitText = hasLimit ? formatMoney(limitMinor, format) : "";

  return {
    ru: `Исчерпан месячный лимит расходов этого ключа${
      hasLimit ? ` (${limitText})` : ""
    }. Он обновится 1-го числа по московскому времени; изменить лимит: ${API_KEYS_URL}`,
    en: `The monthly spend limit of this key${
      hasLimit ? ` (${limitText})` : ""
    } is used up. It resets on the 1st of the month, Moscow time; change the limit: ${API_KEYS_URL}`,
  };
};

const REVOCATION_WORDS: Record<string, BilingualText> = {
  [API_KEY_REVOCATION_REASONS.user]: { ru: "вручную", en: "manually" },
  [API_KEY_REVOCATION_REASONS.passwordReset]: {
    ru: "после сброса пароля",
    en: "after a password reset",
  },
  [API_KEY_REVOCATION_REASONS.logoutAll]: {
    ru: "после «выйти на всех устройствах»",
    en: 'after "log out everywhere"',
  },
  [API_KEY_REVOCATION_REASONS.admin]: {
    ru: "администратором",
    en: "by an administrator",
  },
};

/** `revokedReason` is the stored reason; an unknown or null one is left out. */
export const buildRevokedKeyText = (
  revokedReason: string | null
): BilingualText => {
  const words =
    revokedReason === null ? undefined : REVOCATION_WORDS[revokedReason];

  return {
    ru: `API-ключ отозван${
      words ? ` (${words.ru})` : ""
    }. Создайте новый ключ: ${API_KEYS_URL}`,
    en: `The API key has been revoked${
      words ? ` (${words.en})` : ""
    }. Create a new key: ${API_KEYS_URL}`,
  };
};

export const EXPIRED_KEY_TEXT: BilingualText = {
  ru: `Срок действия API-ключа истёк. Создайте новый ключ: ${API_KEYS_URL}`,
  en: `The API key has expired. Create a new key: ${API_KEYS_URL}`,
};

export const API_DISABLED_TEXT: BilingualText = {
  ru: `Доступ к API закрыт для этого аккаунта. Подробности: ${SITE_URL}`,
  en: `API access is disabled for this account. Details: ${SITE_URL}`,
};

export const EMAIL_NOT_VERIFIED_TEXT: BilingualText = {
  ru: `Подтвердите почту аккаунта GIPITI: ${VERIFY_EMAIL_URL}`,
  en: `Verify the GIPITI account's email address: ${VERIFY_EMAIL_URL}`,
};
