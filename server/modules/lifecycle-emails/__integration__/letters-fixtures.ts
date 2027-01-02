/** Seeding and the stand-in for Resend of the tests of the letters' job. */
import { randomUUID } from "node:crypto";

import { asc, eq } from "drizzle-orm";
import { vi } from "vitest";

import { CONSENT_TEXT_VERSIONS } from "@/lib/email-preferences/consent-text";
import { db } from "@/server/db/connection";
import {
  balance,
  chat,
  type EmailSend,
  type EmailState,
  emailConsent,
  emailSend,
  emailState,
  message,
  user,
} from "@/server/db/schema";
import { seedCurrency } from "@/tests/integration/helpers";

/** 11:05 in Moscow. */
export const TIPS_TIME = new Date("2027-03-20T08:05:00Z");
const DAY_MS = 86_400_000;

export const daysAgo = (days: number, from: Date = TIPS_TIME): Date =>
  new Date(from.getTime() - days * DAY_MS);

type Seed = {
  user?: Partial<typeof user.$inferInsert>;
  /** Absent: no `EmailState` row. */
  state?: Partial<typeof emailState.$inferInsert>;
  isSubscribed?: boolean;
  balanceMinor?: number;
  lastMessageAt?: Date;
};

export const seedAccount = async ({
  user: values,
  state,
  isSubscribed = false,
  balanceMinor,
  lastMessageAt,
}: Seed = {}): Promise<string> => {
  const [{ id: userId }] = await db
    .insert(user)
    .values({
      email: `${randomUUID()}@example.test`,
      emailVerified: true,
      ...values,
    })
    .returning({ id: user.id });
  if (state) {
    await db.insert(emailState).values({ userId, ...state });
  }
  if (isSubscribed) {
    await db.insert(emailConsent).values({
      userId,
      isGranted: true,
      email: "reader@example.test",
      source: "account",
      textVersion: CONSENT_TEXT_VERSIONS.account,
      createdAt: daysAgo(10),
    });
  }
  if (balanceMinor !== undefined) {
    await seedCurrency();
    await db
      .insert(balance)
      .values({ userId, currencyCode: "RUB", topupAmount: balanceMinor });
  }
  if (lastMessageAt) {
    const [{ id: chatId }] = await db
      .insert(chat)
      .values({ userId, title: "chat", createdAt: lastMessageAt })
      .returning({ id: chat.id });
    await db.insert(message).values({
      chatId,
      role: "user",
      parts: [],
      attachments: [],
      createdAt: lastMessageAt,
    });
  }

  return userId;
};

export const readSends = (userId?: string): Promise<EmailSend[]> =>
  db
    .select()
    .from(emailSend)
    .where(userId ? eq(emailSend.userId, userId) : undefined)
    .orderBy(asc(emailSend.createdAt));

export const readState = async (
  userId: string
): Promise<EmailState | undefined> => {
  const [state] = await db
    .select()
    .from(emailState)
    .where(eq(emailState.userId, userId));

  return state;
};

export type SentRequest = {
  idempotencyKey: string | null;
  to: string;
  subject: string;
  headers: Record<string, string> | undefined;
};

export type ResendAnswer = { status: number; name: string } | "ok";

/** Records what would go to Resend and answers as told. */
export const stubResend = (
  answer: (request: SentRequest) => ResendAnswer = () => "ok"
): SentRequest[] => {
  const requests: SentRequest[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation((_url, init) => {
    const body = JSON.parse(String(init?.body));
    const request: SentRequest = {
      idempotencyKey: new Headers(init?.headers).get("idempotency-key"),
      to: body.to,
      subject: body.subject,
      headers: body.headers,
    };
    requests.push(request);
    const result = answer(request);
    if (result === "ok") {
      return Promise.resolve(Response.json({ id: `stub-${randomUUID()}` }));
    }

    return Promise.resolve(
      Response.json(
        { name: result.name, message: "no", statusCode: result.status },
        { status: result.status }
      )
    );
  });

  return requests;
};
