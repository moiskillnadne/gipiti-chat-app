import { z } from "zod/v4";

/**
 * The catalogue of analytics events: the only place an event is defined.
 *
 * Rules:
 * - A name is `object_action` in snake_case, past tense, at most 64 characters.
 * - Props are flat: only string, number and boolean values.
 * - No personal data in props: no email, message text or file names.
 * - Every schema is strict, so a stray key is a bug, not silent data.
 * - `app_*` names are the mobile app's, except the two events of the website's
 *   page about it (`app_page_viewed`, `app_download_clicked`).
 */

const identifier = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z][a-z0-9_]*$/);

const checkoutKind = z.enum(["subscription", "topup"]);
const checkoutSource = z.enum(["paywall", "purchase_page", "account"]);
/** Which screen started the payment. Optional: tabs opened before it send none. */
export type CheckoutSource = z.infer<typeof checkoutSource>;
const checkoutProps = {
  kind: checkoutKind,
  source: checkoutSource.optional(),
};
const paywallSurface = z.enum(["quota_dialog", "spend_banner", "window"]);
/** What opened the payment window of the chat. */
const paywallTrigger = z.enum([
  "threshold_50",
  "threshold_75",
  "balance_empty",
  "visit",
  "banner",
]);
/** Which opening of the window this is in this browser, from 1. */
const showNumber = z.number().int().positive();
const memoryScope = z.enum(["account", "project"]);
const signInProvider = z.enum(["yandex", "vk"]);
const signInMethod = z.enum(["email", ...signInProvider.options]);
const appAuthProps = {
  flow: z.enum(["login", "signup"]),
  method: signInMethod,
};
const chatMode = z.enum(["text", "image", "video"]);

export const analyticsEventSchemas = {
  page_viewed: z.strictObject({ viewId: z.uuid().optional() }),
  experiment_viewed: z.strictObject({
    experiment: identifier,
    variant: identifier,
    isForced: z.boolean(),
    // Not chosen by the split: left out of the test, but counted.
    isFallback: z.boolean(),
    fallbackReason: z.enum(["flag_failed", "not_asked"]).optional(),
  }),
  section_viewed: z.strictObject({ page: identifier, section: identifier }),
  // The home pages' guards: how fast they were, and whether they broke.
  page_speed_measured: z.strictObject({
    lcpMs: z.number().int().nonnegative().optional(),
    inpMs: z.number().int().nonnegative().optional(),
    cls: z.number().nonnegative().optional(),
  }),
  // Never the message: it may hold anything.
  page_error_occurred: z.strictObject({
    kind: z.enum(["error", "rejection"]),
  }),
  // Sent again as the values grow: a report takes the maximum per `viewId`.
  page_engaged: z.strictObject({
    viewId: z.uuid(),
    scrollPercent: z.union([
      z.literal(0),
      z.literal(25),
      z.literal(50),
      z.literal(75),
      z.literal(100),
    ]),
    activeSeconds: z.number().int().min(0).max(1800),
  }),
  landing_prompt_submitted: z.strictObject({
    task: identifier,
    isEdited: z.boolean(),
  }),
  landing_example_used: z.strictObject({ example: identifier }),
  landing_calculator_used: z.strictObject({}),
  faq_opened: z.strictObject({ page: identifier, question: identifier }),
  // The page of the Android app: which of its versions was shown.
  app_page_viewed: z.strictObject({
    variant: z.enum([
      "desktop",
      "android",
      "ios",
      "in_app",
      "update",
      "unavailable",
    ]),
    isFromApp: z.boolean(),
  }),
  app_download_clicked: z.strictObject({
    file: z.enum(["arm64", "armv7"]),
    placement: z.enum(["hero", "steps", "retry"]),
  }),
  // The mobile app's own events. The journal takes them from the app alone, so
  // that no report of the site or of its A/B test counts them.
  app_opened: z.strictObject({ isFirstOpen: z.boolean() }),
  app_auth_started: z.strictObject(appAuthProps),
  app_auth_completed: z.strictObject(appAuthProps),
  app_auth_failed: z.strictObject({ ...appAuthProps, reason: identifier }),
  app_message_sent: z.strictObject({
    modelId: z.string().max(128),
    mode: chatMode,
    isFirstInChat: z.boolean(),
    hasAttachments: z.boolean(),
  }),
  app_answer_failed: z.strictObject({ code: identifier, mode: chatMode }),
  signup_started: z.strictObject({}),
  account_section_opened: z.strictObject({
    section: z.enum([
      "subscription",
      "spending",
      "invite",
      "memory",
      "integrations",
      "api_keys",
      "security",
      "app",
      "help",
    ]),
  }),
  integration_requested: z.strictObject({}),
  referral_link_copied: z.strictObject({}),
  referral_link_shared: z.strictObject({
    channel: z.enum(["system", "telegram", "vk", "email"]),
  }),
  referral_landing_viewed: z.strictObject({}),
  signup_cta_clicked: z.strictObject({ placement: identifier }),
  sign_in_provider_clicked: z.strictObject({ provider: signInProvider }),
  signup_completed: z.strictObject({ method: signInMethod.optional() }),
  signup_failed: z.strictObject({
    reason: identifier,
    method: signInMethod.optional(),
  }),
  login_completed: z.strictObject({ method: signInMethod.optional() }),
  email_verified: z.strictObject({}),
  project_created: z.strictObject({
    template: z.enum(["empty", "coursework", "blog", "legal"]),
  }),
  chat_moved_to_project: z.strictObject({
    direction: z.enum(["in", "out", "between"]),
  }),
  project_chat_started: z.strictObject({}),
  project_file_added: z.strictObject({
    kind: z.enum(["pdf", "docx", "text", "other"]),
  }),
  memory_fact_added: z.strictObject({ scope: memoryScope }),
  memory_fact_edited: z.strictObject({
    scope: memoryScope,
    isMoved: z.boolean(),
  }),
  memory_fact_forgotten: z.strictObject({
    scope: memoryScope,
    origin: z.enum(["chat", "user"]),
  }),
  memory_cleared: z.strictObject({ scope: memoryScope }),
  memory_switched: z.strictObject({
    scope: memoryScope,
    isEnabled: z.boolean(),
  }),
  message_sent: z.strictObject({
    modelId: z.string().max(128),
    mode: chatMode,
    isFirstInChat: z.boolean(),
    hasAttachments: z.boolean(),
  }),
  questions_shown: z.strictObject({ questionCount: z.number().int() }),
  questions_answered: z.strictObject({
    questionCount: z.number().int(),
    skippedCount: z.number().int(),
    hasOwnAnswer: z.boolean(),
  }),
  questions_dismissed: z.strictObject({ questionCount: z.number().int() }),
  // The window with the thoughts and steps of an answer: opened while the
  // model still works, or after the answer.
  answer_steps_opened: z.strictObject({ isWorking: z.boolean() }),
  paywall_shown: z.strictObject({
    surface: paywallSurface,
    threshold: z.number().optional(),
    offer: z.enum(["email_bonus"]).optional(),
    trigger: paywallTrigger.optional(),
    showNumber: showNumber.optional(),
    spentPercent: z.number().int().optional(),
  }),
  paywall_dismissed: z.strictObject({
    trigger: paywallTrigger,
    showNumber,
  }),
  // The offer of a discount in the window that cancels a subscription.
  retention_offer_shown: z.strictObject({}),
  retention_offer_accepted: z.strictObject({}),
  subscription_cancelled: z.strictObject({ hadOffer: z.boolean() }),
  paywall_cta_clicked: z.strictObject({
    surface: paywallSurface,
    cta: z.enum(["top_up", "confirm_email", "subscribe"]).optional(),
    trigger: paywallTrigger.optional(),
    showNumber: showNumber.optional(),
  }),
  checkout_started: z.strictObject({
    ...checkoutProps,
    planCode: z.string().max(64).optional(),
    amountMinor: z.number().int().optional(),
  }),
  checkout_widget_opened: z.strictObject(checkoutProps),
  checkout_abandoned: z.strictObject(checkoutProps),
  payment_failed: z.strictObject({
    ...checkoutProps,
    stage: z.enum(["widget", "poll"]),
    failureCode: identifier.optional(),
  }),
  payment_unconfirmed: z.strictObject(checkoutProps),
  payment_succeeded: z.strictObject({
    ...checkoutProps,
    amountMinor: z.number().int(),
    currencyCode: z.string().length(3),
  }),
};

export type AnalyticsEventSchemas = typeof analyticsEventSchemas;

export type AnalyticsEventName = keyof AnalyticsEventSchemas;

export type AnalyticsEventProps<Name extends AnalyticsEventName> = z.infer<
  AnalyticsEventSchemas[Name]
>;

export const ANALYTICS_EVENT_NAMES = Object.keys(
  analyticsEventSchemas
) as AnalyticsEventName[];

/** The website's events whose names start like the mobile app's own. */
const SITE_EVENTS_ABOUT_APP: ReadonlySet<string> = new Set([
  "app_page_viewed",
  "app_download_clicked",
]);

/** Whether the mobile app sends the event; every other one is the website's. */
export const isAppEventName = (name: AnalyticsEventName): boolean =>
  name.startsWith("app_") && !SITE_EVENTS_ABOUT_APP.has(name);
