/**
 * The wording of the consent to GIPITI's letters. A consent is stored with the
 * version of the text the user was shown, and the full text of every version
 * ever used is kept here as the proof.
 *
 * After any change of these strings in `messages/ru.json`: add a NEW version
 * below and point `CONSENT_TEXT_VERSIONS` at it. Never edit or remove an old
 * one. `__tests__/consent-text.test.ts` fails otherwise.
 */
export type ConsentWording =
  /** The checkbox on the "address confirmed" screen. */
  | "checkbox"
  /** The banner of a new chat. */
  | "banner"
  /** The switch in the account. */
  | "account"
  /** The page the welcome letter's link opens. */
  | "subscribe_page"
  /** The button that takes an unsubscribe back. */
  | "resubscribe";

export const CONSENT_TEXT_VERSIONS = {
  checkbox: "checkbox-2027-01-02",
  banner: "banner-2027-01-02",
  account: "account-2027-01-02",
  subscribe_page: "subscribe-page-2027-01-02",
  resubscribe: "resubscribe-2027-01-02",
} as const satisfies Record<ConsentWording, string>;

export type ConsentText = {
  wording: ConsentWording;
  /** What was on the screen, `{email}` standing for the user's address. */
  lines: readonly string[];
};

export const CONSENT_TEXTS: Readonly<Record<string, ConsentText>> = {
  "checkbox-2027-01-02": {
    wording: "checkbox",
    lines: [
      "Присылать советы по GIPITI на почту",
      "Какие модели попробовать и как тратить меньше. Письма информационные и рекламные, отписаться можно в каждом.",
    ],
  },
  "banner-2027-01-02": {
    wording: "banner",
    lines: [
      "Присылать советы по GIPITI на почту?",
      "Какие модели попробовать и как тратить меньше. Письма информационные и рекламные, отписаться можно в каждом.",
      "Присылать на {email}",
    ],
  },
  "account-2027-01-02": {
    wording: "account",
    lines: [
      "Письма",
      "Советы на почту",
      "Модели под задачу, как тратить меньше, что нового",
      "Письма информационные и рекламные. Коды для входа, чеки и письма о безопасности приходят всегда.",
    ],
  },
  "subscribe-page-2027-01-02": {
    wording: "subscribe_page",
    lines: [
      "Присылать советы на почту?",
      "Какие модели попробовать и как тратить меньше. Два письма за две недели, дальше только по делу. Письма информационные и рекламные, отписаться можно в каждом.",
      "Присылать на {email}",
    ],
  },
  "resubscribe-2027-01-02": {
    wording: "resubscribe",
    lines: [
      "Вы отписались",
      "Советы на {email} больше не придут. Коды для входа, чеки и письма о безопасности будут приходить, как раньше.",
      "Отписались случайно?",
      "Вернуть советы",
    ],
  },
};

/** Whether `textVersion` is a known version of this wording. */
export const isConsentTextVersion = (
  textVersion: string,
  wording: ConsentWording
): boolean =>
  Object.hasOwn(CONSENT_TEXTS, textVersion) &&
  CONSENT_TEXTS[textVersion].wording === wording;
