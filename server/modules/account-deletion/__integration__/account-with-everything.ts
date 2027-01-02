/**
 * An account with a row in every table that can hold something of its own, and
 * the count of those rows.
 */
import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";

import { db } from "@/server/db/connection";
// biome-ignore lint/performance/noNamespaceImport: a row in almost every table
import * as tables from "@/server/db/schema";
import { generateHashedPassword } from "@/server/db/utils";
import { seedSubscriptionPlan } from "@/tests/integration/helpers";

import { seedContent } from "./account-content";
import { seedLetters } from "./account-letters";

export const PASSWORD = "Str0ng!Passw0rd";
const DAY_MS = 24 * 60 * 60 * 1000;

export type SeededAccount = {
  userId: string;
  email: string;
  /** The files that must reach the deletion queue. */
  fileUrls: string[];
  externalSubscriptionId: string;
};

const seedUser = async (
  values: Partial<typeof tables.user.$inferInsert>
): Promise<{ userId: string; email: string }> => {
  const email = `deletion-${randomUUID()}@example.test`;
  const [created] = await db
    .insert(tables.user)
    .values({
      email,
      emailCanonical: email,
      password: generateHashedPassword(PASSWORD),
      emailVerified: true,
      isTester: true,
      utmSource: "source",
      registrationCity: "city",
      signupAnonymousId: randomUUID(),
      signupIpKey: "203.0.113.7",
      ...values,
    })
    .returning({ id: tables.user.id });

  return { userId: created.id, email };
};

const seedMoney = async (userId: string): Promise<string> => {
  const externalSubscriptionId = `sc_${randomUUID()}`;
  const planId = await seedSubscriptionPlan();
  const periodEnd = new Date(Date.now() + 20 * DAY_MS);
  await db.insert(tables.balance).values({
    userId,
    currencyCode: "RUB",
    subscriptionAmount: 500,
    topupAmount: -200,
  });
  await db.insert(tables.userSubscription).values({
    userId,
    subscriptionId: planId,
    currencyCode: "RUB",
    status: "active",
    currentPeriodStart: new Date(),
    currentPeriodEnd: periodEnd,
    nextBillingDate: periodEnd,
    externalSubscriptionId,
    cardToken: "card-token",
  });
  const intent = {
    userId,
    kind: "topup" as const,
    currencyCode: "RUB",
    amount: 10_000,
    metadata: { clientIp: "203.0.113.7", userAgent: "agent" },
    expiresAt: new Date(Date.now() + DAY_MS),
  };
  await db.insert(tables.paymentIntent).values([
    { ...intent, sessionId: randomUUID(), status: "pending" },
    { ...intent, sessionId: randomUUID(), status: "succeeded" },
  ]);
  await db.insert(tables.cancellationFeedback).values({
    userId,
    reasons: ["price"],
    additionalFeedback: "words",
  });

  return externalSubscriptionId;
};

const seedAccess = async (userId: string, email: string): Promise<void> => {
  const [session] = await db
    .insert(tables.authSession)
    .values({
      userId,
      clientKind: "mobile",
      absoluteExpiresAt: new Date(Date.now() + DAY_MS),
    })
    .returning({ id: tables.authSession.id });
  await db.insert(tables.refreshToken).values({
    sessionId: session.id,
    tokenHash: randomUUID(),
    expiresAt: new Date(Date.now() + DAY_MS),
  });
  await db.insert(tables.userIdentity).values({
    userId,
    provider: "yandex",
    providerUserId: randomUUID(),
    email,
  });
  const expiresAt = new Date(Date.now() + DAY_MS);
  await db.insert(tables.signInAttempt).values([
    { purpose: "set_password", userId, expiresAt },
    // A code mailed to the address by a sign-in that names no account yet.
    { purpose: "sign_in", email, expiresAt },
  ]);
  await db.insert(tables.apiKey).values({
    userId,
    name: "key",
    keyHash: randomUUID(),
    keyPrefix: "gip",
    keyLast4: "0000",
  });
};

const seedActivity = async (userId: string): Promise<void> => {
  const [chat] = await db
    .select({ id: tables.chat.id })
    .from(tables.chat)
    .where(eq(tables.chat.userId, userId));
  const [connection] = await db
    .insert(tables.integrationConnection)
    .values({
      userId,
      provider: "linear",
      status: "active" as never,
      sealedCredentials: "unreadable",
    })
    .returning({ id: tables.integrationConnection.id });
  await db.insert(tables.integrationAction).values({
    userId,
    chatId: chat.id,
    connectionId: connection.id,
    provider: "linear",
    toolName: "tool",
    toolArguments: { text: "words" },
    status: "pending",
    expiresAt: new Date(),
  });
  await db.insert(tables.integrationOAuthState).values({
    stateHash: randomUUID(),
    userId,
    provider: "linear",
    sealedPayload: "sealed",
    expiresAt: new Date(),
  });
  await db
    .insert(tables.integrationRequest)
    .values({ userId, serviceName: "words" });
  const [prompt] = await db
    .insert(tables.prompt)
    .values({
      key: randomUUID(),
      category: "text",
      modelId: "model",
      title: "title",
      body: "body",
      tags: [],
    })
    .returning({ id: tables.prompt.id });
  await db
    .insert(tables.promptFavorite)
    .values({ userId, promptId: prompt.id });
  await db
    .insert(tables.quizResponse)
    .values({ userId, quizKey: "onboarding", answers: {} as never });
  await db
    .insert(tables.userActivityDay)
    .values({ userId, activityDay: "2026-12-01" });
  await db.insert(tables.analyticsEvent).values({
    id: randomUUID(),
    name: "event",
    userId,
    props: {},
    context: {},
    createdAt: new Date(),
  });
  await db
    .insert(tables.voiceSession)
    .values({ userId, model: "model", reservedSeconds: 1 });
};

export const seedAccountWithEverything = async (
  values: Partial<typeof tables.user.$inferInsert> = {}
): Promise<SeededAccount> => {
  const { userId, email } = await seedUser(values);
  const externalSubscriptionId = await seedMoney(userId);
  const fileUrls = await seedContent(userId);
  await seedAccess(userId, email);
  await seedActivity(userId);
  await seedLetters(userId, email);
  const friend = await seedUser({});
  const inviter = await seedUser({});
  await db.insert(tables.referral).values([
    { friendUserId: friend.userId, referrerUserId: userId },
    { friendUserId: userId, referrerUserId: inviter.userId },
  ]);

  return { userId, email, fileUrls, externalSubscriptionId };
};

/** The account's rows, by table of `TABLE_FATES`. */
export const countRows = async (
  userId: string
): Promise<Record<string, number>> => {
  const owned = (table: string): string =>
    `SELECT count(*) FROM "${table}" WHERE user_id = '${userId}'`;
  const chats = `SELECT id FROM "Chat" WHERE "userId" = '${userId}'`;
  const memories = `SELECT id FROM "Memory" WHERE user_id = '${userId}'`;
  const queries: Record<string, string> = {
    Chat: `SELECT count(*) FROM "Chat" WHERE "userId" = '${userId}'`,
    Message_v2: `SELECT count(*) FROM "Message_v2" WHERE "chatId" IN (${chats})`,
    Vote_v2: `SELECT count(*) FROM "Vote_v2" WHERE "chatId" IN (${chats})`,
    Stream: `SELECT count(*) FROM "Stream" WHERE "chatId" IN (${chats})`,
    Document: `SELECT count(*) FROM "Document" WHERE "userId" = '${userId}'`,
    MemoryFact: `SELECT count(*) FROM "MemoryFact" WHERE memory_id IN (${memories})`,
    ChatMemoryState: `SELECT count(*) FROM "ChatMemoryState" WHERE memory_id IN (${memories})`,
    ProjectFileText: `SELECT count(*) FROM "ProjectFileText" WHERE file_id IN (SELECT id FROM "ProjectFile" WHERE user_id = '${userId}')`,
    RefreshToken: `SELECT count(*) FROM "RefreshToken" WHERE session_id IN (SELECT id FROM "AuthSession" WHERE user_id = '${userId}')`,
  };
  for (const table of [
    "AuthSession",
    "UserIdentity",
    "SignInAttempt",
    "MessageReport",
    "Upload",
    "Project",
    "ProjectFile",
    "Memory",
    "IntegrationConnection",
    "IntegrationOAuthState",
    "IntegrationAction",
    "IntegrationRequest",
    "ApiKey",
    "PromptFavorite",
    "QuizResponse",
    "UserActivityDay",
    "AnalyticsEvent",
    "VoiceSession",
    "CancellationFeedback",
    "EmailState",
    "EmailConsent",
    "EmailSend",
    "Balance",
    "Transaction",
    "PaymentIntent",
    "UserSubscription",
  ]) {
    queries[table] = owned(table);
  }

  const counts: Record<string, number> = {};
  for (const [table, query] of Object.entries(queries)) {
    const [row] = await db.execute<{ count: string }>(sql.raw(query));
    counts[table] = Number(row.count);
  }

  return counts;
};

export const readUser = async (userId: string): Promise<tables.User> => {
  const [row] = await db
    .select()
    .from(tables.user)
    .where(eq(tables.user.id, userId));

  return row;
};
