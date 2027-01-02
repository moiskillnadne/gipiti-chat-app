/**
 * Every table of the schema and what a deletion does with an account's rows in
 * it. A test fails when a table is missing: decide for a new one here, and in
 * `delete-account-content.ts` or `erase-account.ts` when its rows go.
 */
export type TableFate = {
  /** `stripped`: the rows stay without personal data. */
  fate: "deleted" | "stripped" | "kept" | "not_personal";
  reason: string;
};

const deleted = (reason: string): TableFate => ({ fate: "deleted", reason });
const stripped = (reason: string): TableFate => ({ fate: "stripped", reason });
const kept = (reason: string): TableFate => ({ fate: "kept", reason });
const notPersonal = (reason: string): TableFate => ({
  fate: "not_personal",
  reason,
});

export const TABLE_FATES: Record<string, TableFate> = {
  User: stripped("payments hang on the row; bonus signals stay"),
  AuthSession: deleted("sign-in"),
  RefreshToken: deleted("goes with its session"),
  UserIdentity: deleted("sign-in, holds an address"),
  SignInAttempt: deleted("sign-in, holds an address"),
  Balance: stripped("both pools are forfeited"),
  Transaction: kept("payment records; descriptions are fixed texts of ours"),
  PaymentIntent: stripped("payment records; address and browser dropped"),
  UserSubscription: stripped("payment records; closed, card token dropped"),
  Referral: stripped("payment records; no text, unpaid bonuses settled"),
  SubscriptionDiscount: kept("payment records; ids, a price and counters"),
  CancellationFeedback: deleted("the user's words"),
  Chat: deleted("the user's words"),
  Message_v2: deleted("the user's words"),
  Vote_v2: deleted("goes with the chat"),
  Stream: deleted("goes with the chat"),
  MessageReport: deleted("the user's words"),
  Document: deleted("generated files"),
  Upload: deleted("the user's files"),
  Project: deleted("the user's words"),
  ProjectFile: deleted("the user's files"),
  ProjectFileText: deleted("goes with its file"),
  Memory: deleted("what was remembered about the user"),
  MemoryFact: deleted("goes with its memory"),
  ChatMemoryState: deleted("goes with its chat and memory"),
  IntegrationConnection: deleted("tokens of the user's services"),
  IntegrationOAuthState: deleted("a consent in flight"),
  IntegrationAction: deleted("the user's words"),
  IntegrationRequest: deleted("the user's words"),
  ApiKey: deleted("access"),
  PromptFavorite: deleted("preference"),
  EmailState: deleted("preference"),
  EmailConsent: deleted("holds an address"),
  EmailSend: deleted("letters to the user"),
  QuizResponse: deleted("the user's answers"),
  UserActivityDay: deleted("activity"),
  AnalyticsEvent: deleted("activity"),
  VoiceSession: deleted("activity"),
  BlobDeletion: kept("the queue that deletes the files; ids and file links"),
  LegacyHit: notPersonal("counters of old routes"),
  Currency: notPersonal("catalog"),
  FxRate: notPersonal("catalog"),
  Subscription: notPersonal("catalog"),
  SubscriptionPrice: notPersonal("catalog"),
  Prompt: notPersonal("catalog"),
};
