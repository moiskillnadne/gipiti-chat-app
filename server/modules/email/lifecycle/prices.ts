/**
 * Every price that letters 2 to 4 show, in rubles. Answers are the average
 * charge of new users, a picture and a clip are the usual price (the fallbacks
 * of `lib/marketing/landing-v2-prices.ts`). Check all of them together and move
 * `takenOn` and `answersPeriod` with them.
 */
export const EMAIL_PRICES = {
  takenOn: "2027-01-02",
  /** «среднее списание у новых пользователей в …» */
  answersPeriod: "ноябре и декабре 2026",
  lunaAnswer: 6,
  sonnetAnswer: 15,
  opusAnswer: 61,
  nanoBananaPicture: 7,
  klingClip: 41,
} as const;

const MAX_PRICE_AGE_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

/** For the job that sends the letters: time to take the prices again. */
export const isEmailPricesOutdated = (now: Date): boolean =>
  now.getTime() - new Date(EMAIL_PRICES.takenOn).getTime() >
  MAX_PRICE_AGE_DAYS * DAY_MS;

/** «15 ₽», with a no-break space. */
export const formatRubles = (rubles: number): string => `${rubles}\u00a0₽`;
