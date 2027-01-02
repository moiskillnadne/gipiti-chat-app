import { describe, expect, it } from "vitest";
import {
  ANALYTICS_EVENT_NAMES,
  analyticsEventSchemas,
  isAppEventName,
} from "@/core/analytics/events";

const SNAKE_CASE_PATTERN = /^[a-z][a-z0-9]*(_[a-z0-9]+)+$/;

const validSamples = {
  page_viewed: {},
  experiment_viewed: {
    experiment: "new_landing",
    variant: "new",
    isForced: false,
    isFallback: false,
  },
  section_viewed: { page: "home", section: "pricing" },
  page_speed_measured: { lcpMs: 1400, inpMs: 80, cls: 0.01 },
  page_error_occurred: { kind: "error" },
  page_engaged: {
    viewId: "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e",
    scrollPercent: 75,
    activeSeconds: 42,
  },
  landing_prompt_submitted: { task: "text", isEdited: true },
  landing_example_used: { example: "coursework" },
  landing_calculator_used: {},
  app_page_viewed: { variant: "android", isFromApp: false },
  app_download_clicked: { file: "arm64", placement: "hero" },
  faq_opened: { page: "home", question: "payment" },
  app_opened: { isFirstOpen: true },
  app_auth_started: { flow: "signup", method: "vk" },
  app_auth_completed: { flow: "login", method: "email" },
  app_auth_failed: { flow: "login", method: "yandex", reason: "cancelled" },
  app_message_sent: {
    modelId: "gpt-6-luna",
    mode: "text",
    isFirstInChat: true,
    hasAttachments: false,
  },
  app_answer_failed: { code: "quota_exceeded", mode: "image" },
  signup_started: {},
  sign_in_provider_clicked: { provider: "yandex" },
  account_section_opened: { section: "spending" },
  integration_requested: {},
  referral_link_copied: {},
  referral_link_shared: { channel: "telegram" },
  referral_landing_viewed: {},
  signup_cta_clicked: { placement: "hero" },
  signup_completed: {},
  signup_failed: { reason: "user_exists" },
  login_completed: {},
  email_verified: {},
  project_created: { template: "coursework" },
  chat_moved_to_project: { direction: "between" },
  project_chat_started: {},
  project_file_added: { kind: "pdf" },
  memory_fact_added: { scope: "account" },
  memory_fact_edited: { scope: "project", isMoved: true },
  memory_fact_forgotten: { scope: "account", origin: "chat" },
  memory_cleared: { scope: "project" },
  memory_switched: { scope: "account", isEnabled: false },
  message_sent: {
    modelId: "gpt-6-luna",
    mode: "text",
    isFirstInChat: true,
    hasAttachments: false,
  },
  questions_shown: { questionCount: 3 },
  questions_answered: {
    questionCount: 3,
    skippedCount: 1,
    hasOwnAnswer: false,
  },
  questions_dismissed: { questionCount: 1 },
  answer_steps_opened: { isWorking: true },
  paywall_shown: { surface: "quota_dialog", threshold: 0.5 },
  paywall_dismissed: { trigger: "visit", showNumber: 2 },
  retention_offer_shown: {},
  retention_offer_accepted: {},
  subscription_cancelled: { hadOffer: true },
  paywall_cta_clicked: { surface: "spend_banner" },
  checkout_started: { kind: "topup", amountMinor: 10_000 },
  checkout_widget_opened: { kind: "subscription" },
  checkout_abandoned: { kind: "topup" },
  payment_unconfirmed: { kind: "subscription" },
  payment_failed: { kind: "topup", stage: "poll", failureCode: "declined" },
  payment_succeeded: {
    kind: "topup",
    amountMinor: 10_000,
    currencyCode: "RUB",
  },
} as const;

describe("analytics event catalogue", () => {
  it("names every event in snake_case with at most 64 characters", () => {
    for (const name of ANALYTICS_EVENT_NAMES) {
      expect(name).toMatch(SNAKE_CASE_PATTERN);
      expect(name.length).toBeLessThanOrEqual(64);
    }
  });

  it("knows every section of the account", () => {
    const sections = [
      "subscription",
      "spending",
      "invite",
      "memory",
      "api_keys",
      "security",
      "help",
    ];

    for (const section of sections) {
      expect(
        analyticsEventSchemas.account_section_opened.safeParse({ section })
          .success
      ).toBe(true);
    }
  });

  it("accepts the email bonus props of the paywall events", () => {
    const shown = analyticsEventSchemas.paywall_shown.safeParse({
      surface: "quota_dialog",
      offer: "email_bonus",
    });
    const clicked = analyticsEventSchemas.paywall_cta_clicked.safeParse({
      surface: "quota_dialog",
      cta: "confirm_email",
    });

    expect(shown.success).toBe(true);
    expect(clicked.success).toBe(true);
  });

  it("accepts the events of the payment window", () => {
    const shown = analyticsEventSchemas.paywall_shown.safeParse({
      surface: "window",
      trigger: "threshold_50",
      showNumber: 1,
      spentPercent: 63,
    });
    const clicked = analyticsEventSchemas.paywall_cta_clicked.safeParse({
      surface: "window",
      cta: "subscribe",
      trigger: "banner",
      showNumber: 3,
    });

    expect(shown.success).toBe(true);
    expect(clicked.success).toBe(true);
  });

  it.each([
    "checkout_started",
    "checkout_widget_opened",
    "checkout_abandoned",
    "payment_failed",
    "payment_unconfirmed",
    "payment_succeeded",
  ] as const)("%s accepts a known source and none at all", (name) => {
    const schema = analyticsEventSchemas[name];
    const sample = validSamples[name];

    expect(schema.safeParse(sample).success).toBe(true);
    for (const source of ["paywall", "purchase_page", "account"]) {
      expect(schema.safeParse({ ...sample, source }).success).toBe(true);
    }
    expect(schema.safeParse({ ...sample, source: "elsewhere" }).success).toBe(
      false
    );
  });

  it("has a valid sample for every event", () => {
    expect(Object.keys(validSamples).sort()).toEqual(
      [...ANALYTICS_EVENT_NAMES].sort()
    );
  });

  it.each(ANALYTICS_EVENT_NAMES)("%s accepts its sample", (name) => {
    const result = analyticsEventSchemas[name].safeParse(validSamples[name]);

    expect(result.success).toBe(true);
  });

  it.each(ANALYTICS_EVENT_NAMES)("%s rejects an unknown key", (name) => {
    const result = analyticsEventSchemas[name].safeParse({
      ...validSamples[name],
      extra: "x",
    });

    expect(result.success).toBe(false);
  });

  it.each(ANALYTICS_EVENT_NAMES)("%s rejects nested values", (name) => {
    const key = Object.keys(validSamples[name])[0] ?? "extra";
    const result = analyticsEventSchemas[name].safeParse({
      ...validSamples[name],
      [key]: { nested: true },
    });

    expect(result.success).toBe(false);
  });
});

describe("isAppEventName", () => {
  it("names the app's events, not those of the website's page about it", () => {
    const names = ANALYTICS_EVENT_NAMES.filter(isAppEventName);

    expect(names.sort()).toEqual([
      "app_answer_failed",
      "app_auth_completed",
      "app_auth_failed",
      "app_auth_started",
      "app_message_sent",
      "app_opened",
    ]);
  });
});
