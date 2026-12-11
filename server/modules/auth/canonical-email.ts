const GMAIL_DOMAINS: ReadonlySet<string> = new Set([
  "gmail.com",
  "googlemail.com",
]);

const YANDEX_DOMAINS: ReadonlySet<string> = new Set([
  "yandex.ru",
  "ya.ru",
  "yandex.com",
  "yandex.by",
  "yandex.kz",
  "yandex.ua",
]);

/**
 * The mailbox an address delivers to, as one string. Two addresses with the
 * same canonical form are the same inbox, so a person can hold many of them.
 *
 * Rules: trim and lower-case; split at the last `@`; drop the local part from
 * its first `+` (every domain); Gmail ignores dots and `googlemail.com` is
 * `gmail.com`; Yandex aliases (`ya.ru`, `yandex.com`, ...) are `yandex.ru`
 * and read `.` as `-` in the local part. A string without `@` is returned
 * trimmed and lower-cased.
 *
 * Used only for the sign-up bonus check. Login and the unique index use
 * `normalizeEmail`. The migration `0062` backfill repeats these rules in SQL;
 * change both together.
 */
export const canonicalizeEmail = (email: string): string => {
  const lowered = email.trim().toLowerCase();
  const atIndex = lowered.lastIndexOf("@");

  if (atIndex === -1) {
    return lowered;
  }

  const localWithTag = lowered.slice(0, atIndex);
  const domain = lowered.slice(atIndex + 1);
  const plusIndex = localWithTag.indexOf("+");
  const local =
    plusIndex === -1 ? localWithTag : localWithTag.slice(0, plusIndex);

  if (GMAIL_DOMAINS.has(domain)) {
    return `${local.replaceAll(".", "")}@gmail.com`;
  }

  if (YANDEX_DOMAINS.has(domain)) {
    return `${local.replaceAll(".", "-")}@yandex.ru`;
  }

  return `${local}@${domain}`;
};
