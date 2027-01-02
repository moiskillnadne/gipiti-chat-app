export type LifecycleEmailKind =
  | "welcome"
  | "models"
  | "saving"
  | "low_balance"
  | "win_back";

/** What every letter needs from its caller. */
export type LetterContext = {
  /** The site's address, without a slash at the end. */
  appUrl: string;
};

/** What letters 2 to 5 need: they go to subscribers only. */
export type SubscriberLetterContext = LetterContext & {
  /** The unsubscribe page with the reader's token; goes in as it is. */
  unsubscribeUrl: string;
  /** When the reader switched the letters on. */
  consentDate: Date;
};
