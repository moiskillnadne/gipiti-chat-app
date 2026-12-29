import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { vi } from "vitest";

import { db } from "@/server/db/connection";
import {
  type SignInAttempt,
  signInAttempt,
  type User,
  user,
  userIdentity,
} from "@/server/db/schema";
import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";
import type { RegistrationContext } from "@/server/modules/auth/external/registration-context";
import { createSecret } from "@/server/modules/auth/external/secrets";
import { hashToken } from "@/server/modules/auth/reset-token";

const HOUR_MS = 60 * 60 * 1000;
const CODE_PATTERN = /\n(\d{6})\n/;

export const uniqueEmail = (): string => `sign-in-${randomUUID()}@example.test`;

export const contextOf = (
  overrides: Partial<RegistrationContext> = {}
): RegistrationContext => ({
  ip: null,
  geo: { country: null, region: null, city: null, language: null },
  deviceId: null,
  anonymousId: null,
  referralCode: null,
  ...overrides,
});

export type ReturnedAttempt = {
  attempt: SignInAttempt;
  browserHash: string;
  key: { provider: ExternalProviderId; providerUserId: string };
};

/** An attempt as the callback leaves it: state spent, profile saved. */
export const seedReturnedAttempt = async ({
  email,
  provider = "yandex",
  providerUserId = randomUUID(),
}: {
  email: string | null;
  provider?: ExternalProviderId;
  providerUserId?: string;
}): Promise<ReturnedAttempt> => {
  const browserHash = hashToken(createSecret());
  const [attempt] = await db
    .insert(signInAttempt)
    .values({
      purpose: "sign_in",
      provider,
      browserHash,
      stateUsedAt: new Date(),
      providerUserId,
      providerEmail: email,
      expiresAt: new Date(Date.now() + HOUR_MS),
    })
    .returning();

  return { attempt, browserHash, key: { provider, providerUserId } };
};

export const readAttempt = async (id: string): Promise<SignInAttempt> => {
  const [row] = await db
    .select()
    .from(signInAttempt)
    .where(eq(signInAttempt.id, id));

  return row;
};

export const seedAccount = async (
  values: Partial<typeof user.$inferInsert> & { email: string }
): Promise<User> => {
  const [created] = await db.insert(user).values(values).returning();

  return created;
};

export const readAccount = async (email: string): Promise<User[]> =>
  await db.select().from(user).where(sql`lower(${user.email}) = ${email}`);

export const readIdentities = async (userId: string) =>
  await db.select().from(userIdentity).where(eq(userIdentity.userId, userId));

/** Answers every letter and remembers the code of each. */
export const stubMail = (): { codes: string[]; subjects: string[] } => {
  const codes: string[] = [];
  const subjects: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation((_input, init) => {
    const body = JSON.parse(String(init?.body)) as {
      text?: string;
      subject?: string;
    };
    subjects.push(body.subject ?? "");
    const code = body.text?.match(CODE_PATTERN)?.[1];
    if (code) {
      codes.push(code);
    }

    return Promise.resolve(Response.json({ id: randomUUID() }));
  });

  return { codes, subjects };
};

/** Lets the next code be asked for without waiting a minute. */
export const passCooldown = async (attemptId: string): Promise<void> => {
  await db
    .update(signInAttempt)
    .set({
      codeExpiresAt: sql`${signInAttempt.codeExpiresAt} - interval '2 minutes'`,
    })
    .where(eq(signInAttempt.id, attemptId));
};
