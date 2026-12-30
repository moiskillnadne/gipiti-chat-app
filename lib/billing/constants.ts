// Central billing configuration for the currency-based, pay-per-use model.

// Multiplier applied to the raw provider USD cost when charging a user's
// balance: charge = providerUsdCost × liveFxRate × USAGE_MARKUP.
export const USAGE_MARKUP = 1.5;

// Traffic through an API key is charged providerUsdCost × liveFxRate ×
// API_USAGE_MARKUP. Equal to the chat today, but kept apart so that the two
// can be priced differently.
export const API_USAGE_MARKUP = 1.5;

// Currency assigned to a new user's balance until support changes it.
export const DEFAULT_CURRENCY_CODE = "RUB";

// One-time welcome grant for new users, expressed in MAJOR units of the
// default currency (e.g. 50 RUB). Credited to the persistent top-up pool so
// it never resets on renewal.
//
// Deliberately the smallest of the three onboarding grants: it is the only one
// paid out before the email is confirmed, so it is the only one a throwaway
// address can farm. Value was shifted into EMAIL_CONFIRM_BONUS_MAJOR_UNITS to
// keep the headline total intact while making abuse require a real inbox.
export const WELCOME_GRANT_MAJOR_UNITS = 50;

// One-time bonus granted when a user confirms their email, expressed in MAJOR
// units of the default currency (e.g. 100 RUB). Surfaced by the reward banner on
// the subscription dashboard; credited to the persistent top-up pool.
export const EMAIL_CONFIRM_BONUS_MAJOR_UNITS = 100;

// One-time bonus granted when a user completes the onboarding quiz, expressed in
// MAJOR units of the default currency (e.g. 50 RUB). Surfaced by the quiz reward
// banner once the email is confirmed; credited to the persistent top-up pool.
export const ONBOARDING_QUIZ_BONUS_MAJOR_UNITS = 50;

// The three grants above sum to what a new user can earn in total: 200 RUB.
//
// The marketing pages, the model landings and the agent-facing surfaces build
// their offer copy from these constants via the NEW_USER_BONUS_* phrases in
// lib/marketing/landing-content.ts, so they follow automatically. Only the
// manage-subscription FAQ in messages/ru.json still spells the amounts out —
// update it by hand if you change any grant above.

// Below this balance (minor units of the user's currency) an active
// subscriber is shown the "low balance" warning state on the dashboard.
// ~75 RUB by default; purely a UI cue, not an enforcement threshold.
export const LOW_BALANCE_THRESHOLD_MINOR = 7500;

// One-time balance top-up bounds, expressed in MAJOR units of the default
// currency. Enforced on the client, in the create-intent endpoint, and in the
// CloudPayments check webhook.
export const TOPUP_MIN_MAJOR_UNITS = 500;
export const TOPUP_MAX_MAJOR_UNITS = 50_000;

// Internal testers can charge any amount ≥ 1 ₽ to verify the production
// payment flow without paying the real minimum.
export const TOPUP_TESTER_MIN_MAJOR_UNITS = 1;

// Preset chip amounts offered in the top-up dialog (MAJOR units).
export const TOPUP_PRESETS_MAJOR_UNITS = [500, 1000, 2000, 5000] as const;

// Flat provider cost (USD) for a single Tavily request, by search depth.
// Charged to the balance like token usage (no separate quota).
export const SEARCH_COST_USD = {
  basic: 0.005,
  advanced: 0.015,
} as const;

export type SearchDepth = keyof typeof SEARCH_COST_USD;

// Turns a user may have in flight at once, by kind. A slot is held from before
// the balance gate until the turn's charge has been written, so one user's turns
// of a kind are checked against a balance that includes the previous charge.
// Image and video share the media slot.
export const TEXT_TURN_SLOT_LIMIT = 3;
export const MEDIA_TURN_SLOT_LIMIT = 1;

// Requests through API keys that one account may have in flight at once.
// Separate from the chat's slots, so API traffic never blocks the chat.
export const API_TURN_SLOT_LIMIT = 8;

// Minimum spendable balance (minor units of the user's currency) required to
// start a turn. Text turns need a small constant floor. Image and video turns
// need the model's `estimatedCostUsd` priced like a charge; these floors apply
// when the model has no estimate or no FX rate is cached.
export const MIN_TEXT_TURN_BALANCE_MINOR = 100;
export const MIN_IMAGE_TURN_BALANCE_MINOR = 2000;
export const MIN_VIDEO_TURN_BALANCE_MINOR = 20_000;

// A public-API charge whose real cost exceeds the balance may take the top-up
// pool below zero, down to minus this many major units (the account's
// subscription must still be in its paid period plus a grace). The chat never
// goes into debt.
export const API_DEBT_LIMIT_MAJOR_UNITS = 1000;

// An API key is issued and used once the account has paid this much in total
// over its lifetime (card charges for subscriptions and top-ups, minus
// refunds, RUB only; bonuses do not count). Major units of RUB.
export const API_KEYS_MIN_PAID_MAJOR_UNITS = 500;

// The minor-unit exponent of RUB (kopecks). The API-key threshold is counted
// in rubles and read on every paid request, so it does not look the exponent
// up in the currency table.
export const RUB_MINOR_UNITS = 2;

// The referral program. A friend's first payment of at least the minimum pays
// this share of it to the friend and to the inviter, rounded up to a whole
// ruble and capped. RUB only, major units. The inviter is paid after the hold,
// for at most this many friends who paid in one Moscow calendar month.
export const REFERRAL_BONUS_PERCENT = 15;
export const REFERRAL_BONUS_MAX_MAJOR_UNITS = 500;
export const REFERRAL_MIN_PAYMENT_MAJOR_UNITS = 500;
export const REFERRAL_HOLD_DAYS = 7;
export const REFERRAL_MONTHLY_FRIEND_LIMIT = 20;

// Images the in-chat `generateImage` tool may make in one text turn.
export const MAX_GENERATED_IMAGES_PER_TURN = 4;

// What one such image is assumed to cost the provider before it is made. The
// gateway catalog says $0.0336 for a 1K image plus tokens, and $0.041-0.046
// was measured on 2026-12-29; the rest is headroom.
export const CHAT_IMAGE_COST_ESTIMATE_USD = 0.06;

// A text step's output is never capped below this, however little money is
// left: a shorter cap would cut the answer off with nothing useful in it.
export const MIN_CAPPED_OUTPUT_TOKENS = 8000;

// A tool round starts only when the balance pays for it and for the answer
// after it, each assumed to cost as much as the last step.
export const TOOL_ROUND_RESERVE_STEPS = 2;

// The catalog's maximum output is about 1M tokens for many models (often the
// context window, above what providers accept). A cap or a claim never goes
// above this; it is below the smallest provider output limit seen (65,536).
export const STEP_OUTPUT_CEILING_TOKENS = 64_000;

// A step whose money pays for this many output tokens (or the model's whole
// maximum) is sent no cap: a paying user of a 1M-output model is not cut short.
export const UNCAPPED_OUTPUT_TOKENS = 128_000;

// What the model is expected to read after one web search that asks for this
// many results (the tool's default): half of what was measured while the
// model was sent two copies of the text. Other counts scale with it.
export const SEARCH_RESULT_ESTIMATE_TOKENS = 2500;
export const SEARCH_RESULT_ESTIMATE_RESULTS = 5;

// Extracted page text is counted as this many characters per token.
export const EXTRACT_CHARS_PER_TOKEN = 3;

// A further search or extraction of a turn runs only while the balance also
// covers an answer of this many output tokens after it.
export const LOOKUP_ANSWER_RESERVE_TOKENS = 2000;
