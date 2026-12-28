import { desc, type InferSelectModel, sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  date,
  decimal,
  foreignKey,
  index,
  integer,
  json,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import type { QuizAnswers } from "@/lib/quiz/types";
import type { AppUsage } from "@/lib/usage";
import type { IntegrationProviderId } from "@/server/modules/integrations/catalog";
import type { ServicePrompt } from "@/server/modules/integrations/service-prompt";
import type { FactKind } from "@/server/modules/memory/memory-fact";

// ============================================================================
// USER & AUTH
// ============================================================================

export const user = pgTable(
  "User",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    email: varchar("email", { length: 255 }).notNull(),
    password: varchar("password", { length: 255 }),
    emailVerified: boolean("email_verified").default(false).notNull(),
    isTester: boolean("is_tester").default(false).notNull(),
    emailVerificationCode: varchar("email_verification_code", { length: 255 }),
    emailVerificationCodeExpiry: timestamp("email_verification_code_expiry"),
    // Checks made against the current code; a new code resets it. See
    // server/modules/users/queries/take-verification-attempt.ts.
    emailVerificationAttempts: integer("email_verification_attempts")
      .default(0)
      .notNull(),
    resetPasswordToken: varchar("reset_password_token", { length: 255 }),
    resetPasswordTokenExpiry: timestamp("reset_password_token_expiry"),
    // Ends every session of the account at once: the web cookie and each API
    // access token carry the version they were issued under. See
    // server/modules/auth/token-version.ts.
    tokenVersion: integer("token_version").default(0).notNull(),

    // UTM attribution
    utmSource: varchar("utm_source", { length: 255 }),
    utmMedium: varchar("utm_medium", { length: 255 }),
    utmCampaign: varchar("utm_campaign", { length: 255 }),
    utmContent: varchar("utm_content", { length: 255 }),
    utmTerm: varchar("utm_term", { length: 255 }),

    // Registration geolocation (captured once at signup)
    registrationCountry: varchar("registration_country", { length: 2 }),
    registrationRegion: varchar("registration_region", { length: 16 }),
    registrationCity: varchar("registration_city", { length: 255 }),
    registrationLanguage: varchar("registration_language", { length: 35 }),

    // Set for an account created through the API ('ios', 'android'); null
    // for the website and for older accounts. An account with a platform
    // gets its welcome grant when the email is verified, not at sign-up.
    signupPlatform: varchar("signup_platform", { length: 16 }),

    // Signals of the sign-up, kept to decide the new-user bonuses once
    // (see server/modules/auth/signup-bonus-policy.ts). Null for an account
    // that predates them, and for a signal that was not known.
    // The email as `canonicalizeEmail` writes it (dots and tags folded).
    emailCanonical: varchar("email_canonical", { length: 320 }),
    // `toRateLimitIpKey` of the sign-up address (an IPv6 address is its /64).
    signupIpKey: varchar("signup_ip_key", { length: 64 }),
    // The browser's device cookie at sign-up (the website only).
    signupDeviceId: uuid("signup_device_id"),
    // Why the account gets no welcome, email or quiz bonus: `same_mailbox`,
    // `device` or `address`. Null means it is eligible.
    signupBonusWithheldReason: varchar("signup_bonus_withheld_reason", {
      length: 16,
    }),

    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    emailCanonicalIdx: index("user_email_canonical_idx").on(
      table.emailCanonical
    ),
    signupIpKeyCreatedIdx: index("user_signup_ip_key_created_idx")
      .on(table.signupIpKey, table.createdAt)
      .where(sql`${table.signupIpKey} IS NOT NULL`),
    signupDeviceCreatedIdx: index("user_signup_device_created_idx")
      .on(table.signupDeviceId, table.createdAt)
      .where(sql`${table.signupDeviceId} IS NOT NULL`),
    // One account per address, case-insensitively. Emails are normalised on
    // write (see server/modules/auth/normalize-email.ts), but the index is functional so
    // it also constrains legacy mixed-case rows without a data backfill, and
    // closes the race where two concurrent registrations both pass the
    // application-level "does this user exist?" check.
    emailLowerIdx: uniqueIndex("user_email_lower_unique_idx").on(
      sql`lower(${table.email})`
    ),
    resetTokenIdx: index("user_reset_password_token_idx").on(
      table.resetPasswordToken
    ),
    verificationCodeIdx: index("user_email_verification_code_idx").on(
      table.emailVerificationCode
    ),
  })
);

export type User = InferSelectModel<typeof user>;

/**
 * One signed-in API client, such as a phone. The web does not have rows here:
 * its session is the Auth.js cookie.
 */
export const authSession = pgTable(
  "AuthSession",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    // What kind of client holds the session. A varchar, not an enum, so that
    // a new kind needs no migration.
    clientKind: varchar("client_kind", { length: 16 }).notNull(),
    platform: varchar("platform", { length: 32 }),
    deviceName: varchar("device_name", { length: 255 }),
    appVersion: varchar("app_version", { length: 32 }),
    createdIp: varchar("created_ip", { length: 64 }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at").notNull().defaultNow(),
    // Refreshing extends a session only up to this moment.
    absoluteExpiresAt: timestamp("absolute_expires_at").notNull(),
    revokedAt: timestamp("revoked_at"),
    revokedReason: varchar("revoked_reason", { length: 32 }),
  },
  (table) => ({
    activeByUserIdx: index("auth_session_user_id_active_idx")
      .on(table.userId)
      .where(sql`${table.revokedAt} IS NULL`),
  })
);

export type AuthSession = InferSelectModel<typeof authSession>;

/**
 * A refresh token of a session, stored as its SHA-256 hash. A token is
 * replaced each time it is used; `parentId` is the token it replaced.
 */
export const refreshToken = pgTable(
  "RefreshToken",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => authSession.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    parentId: uuid("parent_id"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    expiresAt: timestamp("expires_at").notNull(),
    usedAt: timestamp("used_at"),
  },
  (table) => ({
    tokenHashIdx: uniqueIndex("refresh_token_token_hash_idx").on(
      table.tokenHash
    ),
    sessionIdx: index("refresh_token_session_id_idx").on(table.sessionId),
    parentIdx: index("refresh_token_parent_id_idx").on(table.parentId),
    expiresAtIdx: index("refresh_token_expires_at_idx").on(table.expiresAt),
  })
);

export type RefreshToken = InferSelectModel<typeof refreshToken>;

// ============================================================================
// CURRENCY & FX
// ============================================================================

// Supported balance/billing currencies. ISO 4217 codes.
// `minorUnits` follows ISO 4217 (RUB=2, KZT=2, JPY=0). All monetary amounts in
// other tables are stored as integers in the minor unit of their currency.
export const currency = pgTable("Currency", {
  code: varchar("code", { length: 3 }).primaryKey().notNull(),
  name: varchar("name", { length: 64 }).notNull(),
  symbol: varchar("symbol", { length: 8 }).notNull(),
  minorUnits: integer("minor_units").notNull().default(2),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export type Currency = InferSelectModel<typeof currency>;

// Live FX rates, periodically refreshed. Provider costs are quoted in USD, so
// `baseCurrency` is always USD. Deduction uses the latest row for a quote
// currency; on fetch failure the last cached row is reused.
export const fxRate = pgTable(
  "FxRate",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    baseCurrency: varchar("base_currency", { length: 3 })
      .notNull()
      .default("USD"),
    quoteCurrency: varchar("quote_currency", { length: 3 })
      .notNull()
      .references(() => currency.code),
    // Quote-currency units per 1 unit of base (USD).
    rate: decimal("rate", { precision: 18, scale: 8 }).notNull(),
    source: varchar("source", { length: 64 }).notNull(),
    fetchedAt: timestamp("fetched_at").notNull().defaultNow(),
  },
  (table) => ({
    latestIdx: index("fx_rate_quote_fetched_idx").on(
      table.quoteCurrency,
      table.fetchedAt
    ),
  })
);

export type FxRate = InferSelectModel<typeof fxRate>;

// ============================================================================
// BALANCE — single source of truth for spendable funds (one row per user)
// ============================================================================

// Two pools share one currency:
//   - subscriptionAmount: wiped to 0 and re-credited on each renewal.
//   - topupAmount: persistent, accumulates across time (top-up purchase flow
//     is out of scope for now; the welcome grant lands here so it never resets).
//     Negative only as API debt: a public-API charge may take it down to
//     -API_DEBT_LIMIT_MAJOR_UNITS (`chargeUsage`), and the next subscription
//     renewal or purchase repays it from the new subscription pool.
// Deduction order: subscription pool first, then top-up. No column is
// constrained; the subscription pool is never negative.
export const balance = pgTable("Balance", {
  userId: uuid("user_id")
    .primaryKey()
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  currencyCode: varchar("currency_code", { length: 3 })
    .notNull()
    .references(() => currency.code),
  subscriptionAmount: bigint("subscription_amount", { mode: "number" })
    .notNull()
    .default(0),
  topupAmount: bigint("topup_amount", { mode: "number" }).notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type Balance = InferSelectModel<typeof balance>;

// ============================================================================
// CHAT (unchanged structurally; FK cascades tightened)
// ============================================================================

export const chat = pgTable(
  "Chat",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    createdAt: timestamp("createdAt").notNull(),
    title: text("title").notNull(),
    userId: uuid("userId")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    lastContext: jsonb("lastContext").$type<AppUsage | null>(),
    // The model the chat is bound to. Null for chats from before the binding
    // existed: they take the model of their last assistant message.
    modelId: varchar("modelId", { length: 128 }),
    // The project the chat was created in; null for a chat outside projects.
    projectId: uuid("project_id").references((): AnyPgColumn => project.id, {
      onDelete: "set null",
    }),
    // Time of the newest message, written only for a chat of a project. A
    // regenerate moves it to the time of the resend.
    lastMessageAt: timestamp("last_message_at"),
    // When the chat last left a project; written by a database trigger, so
    // that no path can forget it (migration 0067). The account memory never
    // reads what is older.
    projectLeftAt: timestamp("project_left_at"),
  },
  (table) => ({
    // Serves the sidebar chat list (userId = ? ORDER BY createdAt DESC with
    // createdAt cursors) and the Message_v2 -> Chat -> User join used by
    // period analytics.
    userCreatedIdx: index("chat_user_created_idx").on(
      table.userId,
      table.createdAt
    ),
    // The chats of a project, most recently active first.
    projectLastMessageIdx: index("chat_project_last_message_idx")
      .on(
        table.projectId,
        table.lastMessageAt.desc().nullsFirst(),
        table.id.desc().nullsFirst()
      )
      .where(sql`${table.projectId} IS NOT NULL`),
  })
);

export type Chat = InferSelectModel<typeof chat>;

export const message = pgTable(
  "Message_v2",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    chatId: uuid("chatId")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    role: varchar("role").notNull(),
    parts: json("parts").notNull(),
    attachments: json("attachments").notNull(),
    createdAt: timestamp("createdAt").notNull(),
    modelId: varchar("modelId", { length: 128 }),
  },
  (table) => ({
    // Serves loading a chat's messages in order, the "delete trailing
    // messages after timestamp" edit path, and the join to Chat.
    chatCreatedIdx: index("message_v2_chat_created_idx").on(
      table.chatId,
      table.createdAt
    ),
    // Serves global period filters (messages per day / per period) that have
    // no chat in the predicate; the largest table, previously a seq scan.
    createdAtIdx: index("message_v2_created_at_idx").on(table.createdAt),
  })
);

export type DBMessage = InferSelectModel<typeof message>;

export const vote = pgTable(
  "Vote_v2",
  {
    chatId: uuid("chatId")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    messageId: uuid("messageId")
      .notNull()
      .references(() => message.id, { onDelete: "cascade" }),
    isUpvoted: boolean("isUpvoted").notNull(),
  },
  (table) => {
    return {
      pk: primaryKey({ columns: [table.chatId, table.messageId] }),
    };
  }
);

export type Vote = InferSelectModel<typeof vote>;

export const document = pgTable(
  "Document",
  {
    id: uuid("id").notNull().defaultRandom(),
    createdAt: timestamp("createdAt").notNull(),
    title: text("title").notNull(),
    content: text("content"),
    kind: varchar("kind", {
      enum: ["image", "video", "pdf", "docx", "markdown", "txt", "csv", "pptx"],
    })
      .notNull()
      .default("image"),
    userId: uuid("userId")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    generationId: varchar("generationId", { length: 256 }),
  },
  (table) => {
    return {
      pk: primaryKey({ columns: [table.id, table.createdAt] }),
    };
  }
);

export type Document = InferSelectModel<typeof document>;

export const stream = pgTable(
  "Stream",
  {
    id: uuid("id").notNull().defaultRandom(),
    chatId: uuid("chatId").notNull(),
    createdAt: timestamp("createdAt").notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.id] }),
    chatRef: foreignKey({
      columns: [table.chatId],
      foreignColumns: [chat.id],
    }).onDelete("cascade"),
  })
);

export type Stream = InferSelectModel<typeof stream>;

// ============================================================================
// SUBSCRIPTIONS & BILLING
// ============================================================================

export const billingPeriodEnum = pgEnum("billing_period", [
  "daily",
  "weekly",
  "monthly",
  "annual",
]);

export const subscriptionStatusEnum = pgEnum("subscription_status", [
  "active",
  "past_due",
  "cancelled",
  "expired",
]);

export const paymentIntentStatusEnum = pgEnum("payment_intent_status", [
  "pending",
  "processing",
  "succeeded",
  "failed",
  "expired",
]);

export const paymentIntentKindEnum = pgEnum("payment_intent_kind", [
  "subscription",
  "topup",
]);

// Subscription catalog (dictionary). Immutable once issued — to change pricing,
// add a new SubscriptionPrice row or a new Subscription and deactivate the old.
// No quotas/feature flags: this is a pure pay-per-use model.
export const subscription = pgTable(
  "Subscription",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    code: varchar("code", { length: 64 }).notNull(),
    displayName: varchar("display_name", { length: 128 }),
    billingPeriod: billingPeriodEnum("billing_period")
      .notNull()
      .default("monthly"),
    billingPeriodCount: integer("billing_period_count").notNull().default(1),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    codeIdx: uniqueIndex("subscription_code_idx").on(table.code),
  })
);

export type Subscription = InferSelectModel<typeof subscription>;

// Per-currency price for a subscription. `price` (minor units) is both what the
// user pays and what is credited to Balance.subscriptionAmount on renewal (1:1).
export const subscriptionPrice = pgTable(
  "SubscriptionPrice",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    subscriptionId: uuid("subscription_id")
      .notNull()
      .references(() => subscription.id, { onDelete: "cascade" }),
    currencyCode: varchar("currency_code", { length: 3 })
      .notNull()
      .references(() => currency.code),
    price: bigint("price", { mode: "number" }).notNull(),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    subCurrencyIdx: uniqueIndex("subscription_price_sub_currency_idx").on(
      table.subscriptionId,
      table.currencyCode
    ),
  })
);

export type SubscriptionPrice = InferSelectModel<typeof subscriptionPrice>;

// A user's current subscription. At most one active row per user (enforced by a
// partial unique index). Free users simply have no active row.
export const userSubscription = pgTable(
  "UserSubscription",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    subscriptionId: uuid("subscription_id")
      .notNull()
      .references(() => subscription.id),
    // Locked at signup; must match Balance.currencyCode.
    currencyCode: varchar("currency_code", { length: 3 })
      .notNull()
      .references(() => currency.code),

    status: subscriptionStatusEnum("status").notNull().default("active"),

    currentPeriodStart: timestamp("current_period_start").notNull(),
    currentPeriodEnd: timestamp("current_period_end").notNull(),
    nextBillingDate: timestamp("next_billing_date").notNull(),

    cancelAtPeriodEnd: boolean("cancel_at_period_end").default(false).notNull(),

    // CloudPayments integration
    externalSubscriptionId: varchar("external_subscription_id", {
      length: 128,
    }),
    cardToken: varchar("card_token", { length: 128 }),
    cardMask: varchar("card_mask", { length: 32 }),

    // Last payment (minor units of currencyCode)
    lastPaymentDate: timestamp("last_payment_date"),
    lastPaymentAmount: bigint("last_payment_amount", { mode: "number" }),

    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
    cancelledAt: timestamp("cancelled_at"),
  },
  (table) => ({
    activeUserIdx: uniqueIndex("user_subscription_active_user_idx")
      .on(table.userId)
      .where(sql`${table.status} = 'active'`),
    statusIdx: index("user_subscription_status_idx").on(table.status),
    // The latest subscription of a user (`getLatestSubscription`), read on
    // every public API request.
    userPeriodEndIdx: index("user_subscription_user_period_end_idx").on(
      table.userId,
      desc(table.currentPeriodEnd)
    ),
    nextBillingIdx: index("user_subscription_next_billing_idx").on(
      table.nextBillingDate
    ),
  })
);

export type UserSubscription = InferSelectModel<typeof userSubscription>;

// Payment lifecycle tracking for redirect recovery. `kind` distinguishes a
// recurring subscription purchase from a one-off top-up (top-up flow TBD).
export const paymentIntent = pgTable(
  "PaymentIntent",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    sessionId: varchar("session_id", { length: 64 }).notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),

    kind: paymentIntentKindEnum("kind").notNull().default("subscription"),
    subscriptionId: uuid("subscription_id").references(() => subscription.id),

    currencyCode: varchar("currency_code", { length: 3 })
      .notNull()
      .references(() => currency.code),
    // Minor units of currencyCode.
    amount: bigint("amount", { mode: "number" }).notNull(),

    status: paymentIntentStatusEnum("status").notNull().default("pending"),

    externalTransactionId: varchar("external_transaction_id", { length: 128 }),
    externalSubscriptionId: varchar("external_subscription_id", {
      length: 128,
    }),

    failureReason: text("failure_reason"),

    // `Idempotency-Key` of `POST /api/v1/payment-intents`. Null for intents
    // made by the legacy routes and by the pay webhook (renewals).
    idempotencyKey: varchar("idempotency_key", { length: 128 }),

    metadata: jsonb("metadata").$type<{
      subscriptionCode?: string;
      billingPeriod?: string;
      /** A charge recorded but not put on the balance: a refund debits nothing. */
      isNotCredited?: boolean;
      /** The pool reset `recurrent` made for this payment before `pay` did. */
      poolResetId?: string;
      clientIp?: string;
      userAgent?: string;
    }>(),

    expiresAt: timestamp("expires_at").notNull(),

    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    sessionIdIdx: uniqueIndex("payment_intent_session_id_idx").on(
      table.sessionId
    ),
    userIdStatusIdx: index("payment_intent_user_id_status_idx").on(
      table.userId,
      table.status
    ),
    expiresAtIdx: index("payment_intent_expires_at_idx").on(table.expiresAt),
    createdAtIdx: index("payment_intent_created_at_idx").on(table.createdAt),
    userIdempotencyKeyIdx: uniqueIndex(
      "payment_intent_user_idempotency_key_idx"
    )
      .on(table.userId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
  })
);

export type PaymentIntent = InferSelectModel<typeof paymentIntent>;

// ============================================================================
// TRANSACTION — single audit log for every balance movement
// ============================================================================

export const transactionTypeEnum = pgEnum("transaction_type", [
  "welcome",
  "email_bonus",
  "quiz_bonus",
  "subscription_renewal",
  "subscription_purchase",
  "topup_purchase",
  "usage_debit",
  "refund",
  "adjustment",
  "debt_repayment",
]);

export const balancePoolEnum = pgEnum("balance_pool", [
  "subscription",
  "topup",
]);

// Replaces the old TokenBalanceTransaction + all per-feature usage logs.
// `amount` is signed minor units (negative = debit). Usage debits snapshot the
// full pricing inputs (usdCost, fxRate, markup) so any charge is reproducible.
export const transaction = pgTable(
  "Transaction",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),

    type: transactionTypeEnum("type").notNull(),
    currencyCode: varchar("currency_code", { length: 3 })
      .notNull()
      .references(() => currency.code),
    pool: balancePoolEnum("pool").notNull(),

    amount: bigint("amount", { mode: "number" }).notNull(),
    subscriptionBalanceAfter: bigint("subscription_balance_after", {
      mode: "number",
    }).notNull(),
    topupBalanceAfter: bigint("topup_balance_after", {
      mode: "number",
    }).notNull(),

    // Usage-debit pricing snapshot (nullable for credits)
    usdCost: decimal("usd_cost", { precision: 18, scale: 10 }),
    fxRate: decimal("fx_rate", { precision: 18, scale: 8 }),
    markup: decimal("markup", { precision: 6, scale: 4 }),
    modelId: varchar("model_id", { length: 128 }),

    chatId: uuid("chat_id").references(() => chat.id, { onDelete: "set null" }),
    messageId: uuid("message_id").references(() => message.id, {
      onDelete: "set null",
    }),
    // The API key a usage debit was made through; null for the chat and for
    // credits. Deleting the key keeps the transaction.
    apiKeyId: uuid("api_key_id").references(() => apiKey.id, {
      onDelete: "set null",
    }),

    referenceType: varchar("reference_type", { length: 32 }),
    referenceId: varchar("reference_id", { length: 128 }),
    description: text("description"),
    metadata: jsonb("metadata").$type<{
      subscriptionCode?: string;
      subscriptionId?: string;
      paymentIntentId?: string;
      refundOf?: string;
      refundedAmount?: number;
      /** `refund` of a charge that was never put on the balance. */
      isNotCredited?: boolean;
      previousSubscriptionAmount?: number;
      previousTopupAmount?: number;
      requestedAmount?: number;
      shortfallAmount?: number;
      debtAmount?: number;
      repaidAmount?: number;
      inputTokens?: number;
      cacheReadTokens?: number;
      cacheWriteTokens?: number;
      noCacheTokens?: number;
    }>(),

    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    userIdIdx: index("transaction_user_id_idx").on(table.userId),
    userCreatedIdx: index("transaction_user_created_idx").on(
      table.userId,
      table.createdAt
    ),
    typeIdx: index("transaction_type_idx").on(table.type),
    // Period analytics filter on type = 'usage_debit' AND created_at range.
    // (user_id, created_at) cannot serve a global range and the type-only
    // index has low selectivity because usage_debit dominates.
    typeCreatedIdx: index("transaction_type_created_idx").on(
      table.type,
      table.createdAt
    ),
    referenceIdx: index("transaction_reference_idx").on(
      table.referenceType,
      table.referenceId
    ),
    // One charge per gateway generation: a retried settlement cannot charge
    // the same generation twice. Other reference types are not constrained.
    generationReferenceUniqueIdx: uniqueIndex(
      "transaction_generation_reference_unique_idx"
    )
      .on(table.referenceType, table.referenceId)
      .where(sql`${table.referenceType} = 'gateway_generation'`),
    // The usage table's "API" filter: one user's key-made rows, newest first.
    userApiCreatedIdx: index("transaction_user_api_created_idx")
      .on(table.userId, table.createdAt)
      .where(sql`${table.apiKeyId} IS NOT NULL`),
    // "How much has this account paid": card charges and refunds only.
    userPaymentIdx: index("transaction_user_payment_idx")
      .on(table.userId)
      .where(
        sql`${table.type} IN ('subscription_purchase', 'subscription_renewal', 'topup_purchase', 'refund')`
      ),
    // The spend of a key this month: only the few rows made through a key.
    apiKeyCreatedIdx: index("transaction_api_key_created_idx")
      .on(table.apiKeyId, table.createdAt)
      .where(sql`${table.apiKeyId} IS NOT NULL`),
  })
);

export type Transaction = InferSelectModel<typeof transaction>;

// Cancellation feedback — product analytics, retained from the old schema.
export const cancellationFeedback = pgTable(
  "CancellationFeedback",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    subscriptionId: uuid("subscription_id").references(
      () => userSubscription.id,
      { onDelete: "set null" }
    ),

    reasons: jsonb("reasons").$type<string[]>().notNull(),
    additionalFeedback: text("additional_feedback"),

    subscriptionCode: varchar("subscription_code", { length: 64 }),
    billingPeriod: billingPeriodEnum("billing_period"),
    subscriptionDurationDays: integer("subscription_duration_days"),

    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    userIdIdx: index("cancellation_feedback_user_id_idx").on(table.userId),
    createdAtIdx: index("cancellation_feedback_created_at_idx").on(
      table.createdAt
    ),
  })
);

export type CancellationFeedback = InferSelectModel<
  typeof cancellationFeedback
>;

// ============================================================================
// PROJECT
// ============================================================================

export const project = pgTable(
  "Project",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 128 }).notNull(),
    description: varchar("description", { length: 280 }),
    swatch: varchar("swatch", { length: 16 }),
    contextEntries: jsonb("context_entries").$type<string[]>().notNull(),
    isDefault: boolean("is_default").default(false).notNull(),
    pinned: boolean("pinned").default(false).notNull(),
    usageCount: integer("usage_count").default(0).notNull(),
    // Null while the project is active.
    archivedAt: timestamp("archived_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    userIdIdx: index("project_user_id_idx").on(table.userId),
  })
);

export type Project = InferSelectModel<typeof project>;

export type UploadPurpose = "chat_attachment" | "project_file";
export type UploadStatus = "pending" | "ready" | "rejected";

/**
 * One file a client sends straight to the Blob store (roadmap Phase 5b). The
 * row is made before the bytes move: it says who may upload which pathname,
 * which type and size were signed, and, once `complete` has looked at the
 * stored blob, what the file turned out to be.
 */
export const upload = pgTable(
  "Upload",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    // Varchars with a TS-only union, so a new purpose or status needs no migration.
    purpose: varchar("purpose", { length: 32 })
      .$type<UploadPurpose>()
      .notNull(),
    status: varchar("status", { length: 16 })
      .$type<UploadStatus>()
      .notNull()
      .default("pending"),
    // The pathname the client's token is signed for; written once in the store.
    pathname: varchar("pathname", { length: 1024 }).notNull(),
    filename: varchar("filename", { length: 255 }).notNull(),
    declaredMediaType: varchar("declared_media_type", {
      length: 128,
    }).notNull(),
    declaredSizeBytes: integer("declared_size_bytes").notNull(),
    // The size cap that was signed into the token.
    maxSizeBytes: integer("max_size_bytes").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    // Set when the upload is ready: what a client and a chat turn refer to.
    url: text("url"),
    name: varchar("name", { length: 256 }),
    mediaType: varchar("media_type", { length: 128 }),
    sizeBytes: integer("size_bytes"),
    isTruncated: boolean("is_truncated").notNull().default(false),
    rejectionReason: varchar("rejection_reason", { length: 32 }),
    // Set in the transaction that makes a project file from the upload: an
    // upload becomes a file once, even if that file is deleted later.
    attachedAt: timestamp("attached_at"),
    // Set by the first `complete` that found no blob: such an upload no longer
    // waits for its bytes and does not count toward the pending cap, but stays
    // `pending`.
    bytesMissingAt: timestamp("bytes_missing_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    pathnameIdx: uniqueIndex("upload_pathname_idx").on(table.pathname),
    userIdIdx: index("upload_user_id_idx").on(table.userId),
    statusCreatedAtIdx: index("upload_status_created_at_idx").on(
      table.status,
      table.createdAt
    ),
  })
);

export type Upload = InferSelectModel<typeof upload>;

/**
 * One live voice dictation (voice input in the composer). `reservedSeconds`
 * is taken from the user's daily allowance when it starts; `usedSeconds` is
 * what the client reported at the end (never above the reservation), null
 * while the session is unfinished, when the reservation counts in full.
 */
export const voiceSession = pgTable(
  "VoiceSession",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    model: varchar("model", { length: 128 }).notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    reservedSeconds: integer("reserved_seconds").notNull(),
    usedSeconds: integer("used_seconds"),
    finishedAt: timestamp("finished_at"),
  },
  (table) => ({
    userIdCreatedAtIdx: index("voice_session_user_id_created_at_idx").on(
      table.userId,
      table.createdAt
    ),
  })
);

export type VoiceSession = InferSelectModel<typeof voiceSession>;

/**
 * A file of our Blob store whose message, project or project file was deleted
 * and that the hourly cron may delete once nothing refers to it (see
 * server/modules/uploads/delete-queued-blobs.ts). No foreign key to `User`: a
 * file must still be deleted after its account.
 */
export const blobDeletion = pgTable(
  "BlobDeletion",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    userId: uuid("user_id").notNull(),
    url: text("url").notNull(),
    // The URL came from a `ProjectFile` row of the user: proof of ownership
    // that is gone once the row is.
    isProjectFile: boolean("is_project_file").notNull().default(false),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    notBefore: timestamp("not_before").notNull(),
    attempts: integer("attempts").notNull().default(0),
    lastError: varchar("last_error", { length: 64 }),
  },
  (table) => ({
    userUrlIdx: uniqueIndex("blob_deletion_user_url_idx").on(
      table.userId,
      table.url
    ),
    notBeforeIdx: index("blob_deletion_not_before_idx").on(table.notBefore),
  })
);

export type BlobDeletion = InferSelectModel<typeof blobDeletion>;

export const apiKey = pgTable(
  "ApiKey",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 64 }).notNull(),
    // SHA-256 hex of the full key; the key itself is never stored.
    keyHash: varchar("key_hash", { length: 64 }).notNull(),
    // `sk-gipiti-` and the first 4 random characters, for the masked display.
    keyPrefix: varchar("key_prefix", { length: 16 }).notNull(),
    keyLast4: varchar("key_last4", { length: 4 }).notNull(),
    // Monthly limit in minor units of the user's currency; null is no limit.
    spendLimitMinor: bigint("spend_limit_minor", { mode: "number" }),
    expiresAt: timestamp("expires_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at"),
    revokedAt: timestamp("revoked_at"),
    // A varchar with a TS-only union (`ApiKeyRevocationReason` in the module).
    revokedReason: varchar("revoked_reason", { length: 32 }),
    // Chat clients that hide API errors get a refusal as a normal answer.
    shouldAnswerErrorsAsText: boolean("answer_errors_as_text")
      .notNull()
      .default(false),
  },
  (table) => ({
    keyHashIdx: uniqueIndex("api_key_key_hash_idx").on(table.keyHash),
    userIdIdx: index("api_key_user_id_idx").on(table.userId),
  })
);

export type ApiKey = InferSelectModel<typeof apiKey>;

export const projectFile = pgTable(
  "ProjectFile",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 256 }).notNull(),
    size: integer("size").notNull(),
    mimeType: varchar("mime_type", { length: 128 }).notNull(),
    blobUrl: text("blob_url").notNull(),
    pathname: text("pathname").notNull(),
    // The upload this file came from; null for a file made by the legacy route.
    uploadId: uuid("upload_id").references(() => upload.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    projectIdIdx: index("project_file_project_id_idx").on(table.projectId),
    uploadIdIdx: uniqueIndex("project_file_upload_id_idx").on(table.uploadId),
  })
);

export type ProjectFile = InferSelectModel<typeof projectFile>;

export type ProjectFileTextStatus =
  | "pending"
  | "ready"
  | "no_text"
  | "unsupported"
  | "failed";

/**
 * The text read out of a project file, kept apart from `ProjectFile` so that
 * file lists never load it. No row: nobody has tried to read the file yet.
 */
export const projectFileText = pgTable("ProjectFileText", {
  fileId: uuid("file_id")
    .primaryKey()
    .notNull()
    .references(() => projectFile.id, { onDelete: "cascade" }),
  status: varchar("status", { length: 16 })
    .$type<ProjectFileTextStatus>()
    .notNull(),
  text: text("text"),
  charCount: integer("char_count").notNull().default(0),
  isTruncated: boolean("is_truncated").notNull().default(false),
  /** How often reading was started; a file is given up after a few. */
  attempts: integer("attempts").notNull().default(0),
  /** When an attempt last started or ended. */
  extractedAt: timestamp("extracted_at").notNull().defaultNow(),
});

// ============================================================================
// MEMORY
// ============================================================================

/**
 * What GIPITI remembers for one account (`projectId` null) or one project. The
 * row is made on first need: no row means enabled and empty.
 */
export const memory = pgTable(
  "Memory",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").references(() => project.id, {
      onDelete: "cascade",
    }),
    isEnabled: boolean("is_enabled").notNull().default(true),
    // Set when the memory is enabled again or cleared: nothing older is read.
    readFrom: timestamp("read_from"),
    // Changes with every write of facts by the user, and with nothing else.
    editedAt: timestamp("edited_at"),
    // The pass that holds the memory; see `claim-memories.ts`.
    leaseToken: uuid("lease_token"),
    leaseUntil: timestamp("lease_until"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    accountIdx: uniqueIndex("memory_account_idx")
      .on(table.userId)
      .where(sql`${table.projectId} IS NULL`),
    projectIdx: uniqueIndex("memory_project_idx")
      .on(table.projectId)
      .where(sql`${table.projectId} IS NOT NULL`),
  })
);

export type Memory = InferSelectModel<typeof memory>;

export const memoryFact = pgTable(
  "MemoryFact",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    memoryId: uuid("memory_id")
      .notNull()
      .references(() => memory.id, { onDelete: "cascade" }),
    text: varchar("text", { length: 240 }).notNull(),
    kind: varchar("kind", { length: 16 }).$type<FactKind>().notNull(),
    // "user": written or edited by the user, never changed by the extraction.
    origin: varchar("origin", { length: 8 }).$type<"chat" | "user">().notNull(),
    sourceChatId: uuid("source_chat_id").references(() => chat.id, {
      onDelete: "set null",
    }),
    // No foreign key: a deleted message is how a fact loses its source.
    sourceMessageId: uuid("source_message_id"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    memoryCreatedIdx: index("memory_fact_memory_created_idx").on(
      table.memoryId,
      table.createdAt,
      table.id
    ),
    sourceChatIdx: index("memory_fact_source_chat_idx").on(table.sourceChatId),
  })
);

export type MemoryFactRow = InferSelectModel<typeof memoryFact>;

/** How far one chat was read for one memory, and when to read it again. */
export const chatMemoryState = pgTable(
  "ChatMemoryState",
  {
    chatId: uuid("chat_id")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    memoryId: uuid("memory_id")
      .notNull()
      .references(() => memory.id, { onDelete: "cascade" }),
    readFrom: timestamp("read_from"),
    processedThrough: timestamp("processed_through"),
    dueAt: timestamp("due_at"),
    attempts: integer("attempts").notNull().default(0),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.chatId, table.memoryId] }),
    memoryIdx: index("chat_memory_state_memory_idx").on(table.memoryId),
    dueIdx: index("chat_memory_state_due_idx")
      .on(table.dueAt)
      .where(sql`${table.dueAt} IS NOT NULL`),
  })
);

export type ChatMemoryState = InferSelectModel<typeof chatMemoryState>;

// ============================================================================
// INTEGRATIONS (services a user connected over MCP)
// ============================================================================

/** A tool of a connected service, as its server described it (cleaned). */
export type IntegrationTool = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** The call may change something, so the user confirms it first. */
  isWrite: boolean;
};

/** One connected service of one account. */
export const integrationConnection = pgTable(
  "IntegrationConnection",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    provider: varchar("provider", { length: 32 })
      .$type<IntegrationProviderId>()
      .notNull(),
    status: varchar("status", { length: 16 })
      .$type<"active" | "needs_reauth">()
      .notNull()
      .default("active"),
    // Which account of the service this is (an email), when it tells us.
    accountLabel: varchar("account_label", { length: 320 }),
    // Tokens and the OAuth client they belong to, sealed with AES-256-GCM
    // (server/modules/integrations/sealed-secret.ts). Never leaves the server.
    sealedCredentials: text("sealed_credentials").notNull(),
    accessTokenExpiresAt: timestamp("access_token_expires_at"),
    // Raised by every write of the tokens; a refresh commits only over the
    // version it read.
    tokenVersion: integer("token_version").notNull().default(0),
    refreshLeaseUntil: timestamp("refresh_lease_until"),
    tools: jsonb("tools").$type<IntegrationTool[]>().notNull().default([]),
    toolsReadAt: timestamp("tools_read_at"),
    // The rules the list was made with (`TOOL_RULES_VERSION`).
    toolsRulesVersion: integer("tools_rules_version").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    userProviderIdx: uniqueIndex("integration_connection_user_provider_idx").on(
      table.userId,
      table.provider
    ),
  })
);

export type IntegrationConnection = InferSelectModel<
  typeof integrationConnection
>;

/** A consent screen the user was sent to and has not come back from yet. */
export const integrationOAuthState = pgTable(
  "IntegrationOAuthState",
  {
    // SHA-256 of the `state` parameter; the value itself is not stored.
    stateHash: varchar("state_hash", { length: 64 }).primaryKey().notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    provider: varchar("provider", { length: 32 })
      .$type<IntegrationProviderId>()
      .notNull(),
    sealedPayload: text("sealed_payload").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
  },
  (table) => ({
    userIdx: index("integration_oauth_state_user_idx").on(table.userId),
  })
);

/**
 * A change the model proposed in a connected service. It runs only after the
 * user approves it, with exactly the arguments stored here.
 */
export const integrationAction = pgTable(
  "IntegrationAction",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    chatId: uuid("chat_id")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    // The connection the action was proposed for: it never runs on another
    // account the user connected later.
    connectionId: uuid("connection_id").references(
      () => integrationConnection.id,
      { onDelete: "set null" }
    ),
    provider: varchar("provider", { length: 32 })
      .$type<IntegrationProviderId>()
      .notNull(),
    toolName: varchar("tool_name", { length: 128 }).notNull(),
    toolArguments: jsonb("tool_arguments")
      .$type<Record<string, unknown>>()
      .notNull(),
    // What the ids in the arguments name, as the service itself answered when
    // the action was proposed. For the card only; never sent.
    targetLabels: jsonb("target_labels").$type<Record<string, string>>(),
    // The question the service asked when the approved change was sent
    // (`service-prompt.ts`): the action waits for the user's choice.
    servicePrompt: jsonb("service_prompt").$type<ServicePrompt>(),
    status: varchar("status", { length: 16 })
      .$type<
        "pending" | "running" | "succeeded" | "failed" | "denied" | "unknown"
      >()
      .notNull()
      .default("pending"),
    resultSummary: text("result_summary"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    expiresAt: timestamp("expires_at").notNull(),
    decidedAt: timestamp("decided_at"),
    // When a sent change ended: what the model is told is dated by it.
    finishedAt: timestamp("finished_at"),
  },
  (table) => ({
    userIdx: index("integration_action_user_idx").on(table.userId),
    chatIdx: index("integration_action_chat_idx").on(table.chatId),
    connectionIdx: index("integration_action_connection_idx").on(
      table.connectionId
    ),
  })
);

export type IntegrationAction = InferSelectModel<typeof integrationAction>;

/** A service a user wrote that they miss among the integrations. */
export const integrationRequest = pgTable(
  "IntegrationRequest",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    serviceName: varchar("service_name", { length: 120 }).notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    // One row for a user and a service, whatever the letter case.
    userServiceIdx: uniqueIndex("integration_request_user_service_idx").on(
      table.userId,
      sql`lower(${table.serviceName})`
    ),
  })
);

// ============================================================================
// PROMPT LIBRARY
// ============================================================================

export const prompt = pgTable(
  "Prompt",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    // Stable identifier from the curated catalog (e.g. "t1") so seeds can
    // upsert idempotently by key. Seeding the catalog is a separate task.
    key: varchar("key", { length: 64 }).notNull().unique(),
    category: varchar("category", { length: 32 }).notNull(),
    modelId: varchar("model_id", { length: 64 }).notNull(),
    title: varchar("title", { length: 200 }).notNull(),
    body: text("body").notNull(),
    tags: jsonb("tags").$type<string[]>().notNull(),
    sortOrder: integer("sort_order").default(0).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    categoryIdx: index("prompt_category_idx").on(table.category),
  })
);

export type Prompt = InferSelectModel<typeof prompt>;

export const promptFavorite = pgTable(
  "PromptFavorite",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    promptId: uuid("prompt_id")
      .notNull()
      .references(() => prompt.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.userId, table.promptId] }),
  })
);

export type PromptFavorite = InferSelectModel<typeof promptFavorite>;

// ============================================================================
// QUIZZES (reward-driven onboarding / profiling surveys)
// ============================================================================

// One completed quiz response per user per quiz. `quizKey` namespaces the quiz
// (e.g. "onboarding") so the same table backs any future reward quiz; the unique
// (userId, quizKey) index makes completion a single row and blocks duplicates.
export const quizResponse = pgTable(
  "QuizResponse",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    quizKey: varchar("quiz_key", { length: 64 }).notNull(),
    answers: jsonb("answers").$type<QuizAnswers>().notNull(),
    completedAt: timestamp("completed_at").notNull().defaultNow(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    userQuizIdx: uniqueIndex("quiz_response_user_quiz_idx").on(
      table.userId,
      table.quizKey
    ),
  })
);

export type QuizResponse = InferSelectModel<typeof quizResponse>;

// ============================================================================
// ACTIVITY (one row per user per Moscow calendar day with an authenticated request)
// ============================================================================

// Written fire-and-forget by server/http/record-user-activity.ts and read by the
// admin dashboard for DAU / MAU / retention. `activity_day` is the Moscow calendar
// day computed in the app (not in SQL) so the dedup key and the row always agree.
export const userActivityDay = pgTable(
  "UserActivityDay",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    // Drizzle's default `date` mode is "string": values are "YYYY-MM-DD".
    activityDay: date("activity_day").notNull(),
    firstSeenAt: timestamp("first_seen_at").notNull().defaultNow(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.userId, table.activityDay] }),
    dayIdx: index("user_activity_day_day_idx").on(table.activityDay),
  })
);

export type UserActivityDay = InferSelectModel<typeof userActivityDay>;

// ============================================================================
// LEGACY HITS (how often an old route or server action is still called)
// ============================================================================

// Written by server/http/legacy-hit.ts, one upsert per hit. `name` is
// "<METHOD> <path>" for a route and "action <name>" for a server action; `day`
// is the UTC calendar day. A legacy route can be deleted when its name has no
// hits for 14 days.
export const legacyHit = pgTable(
  "LegacyHit",
  {
    name: varchar("name", { length: 128 }).notNull(),
    // Drizzle's default `date` mode is "string": values are "YYYY-MM-DD".
    day: date("day").notNull(),
    count: integer("count").notNull().default(0),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.name, table.day] }),
  })
);

export type LegacyHit = InferSelectModel<typeof legacyHit>;
