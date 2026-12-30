import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { db } from "@/server/db/connection";
import {
  apiKey,
  authSession,
  chat,
  integrationAction,
  integrationConnection,
  integrationOAuthState,
  user,
} from "@/server/db/schema";
import {
  findIdentityOwner,
  insertIdentity,
} from "@/server/modules/auth/external/queries/user-identities";
import { sendSignInCode } from "@/server/modules/auth/external/sign-in-code";
import { submitSignInCode } from "@/server/modules/auth/external/submit-sign-in-code";
import {
  issueTicket,
  redeemTicket,
} from "@/server/modules/auth/external/tickets";
import { hashToken } from "@/server/modules/auth/reset-token";
import { issueTokenPair } from "@/server/modules/auth/sessions";
import {
  closeDatabaseConnection,
  readTransactions,
  seedCurrency,
  settleWithinDeadline,
} from "@/tests/integration/helpers";
import {
  contextOf,
  passCooldown,
  type ReturnedAttempt,
  readAccount,
  readAttempt,
  readIdentities,
  seedAccount,
  seedReturnedAttempt,
  stubMail,
  uniqueEmail,
} from "./sign-in-scenarios";

// The sign-up flag reads the request's headers and cookies, and there is no
// request here. The flag then answers its default: sign-up open.
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers()),
  cookies: () => Promise.resolve({ get: () => null, getAll: () => [] }),
}));

const HOUR_MS = 60 * 60 * 1000;
const DEADLINE_MS = 20_000;

// Above the deadline, so that hung work is reported as such and not as a slow
// test (vitest's own limit is 5 s).
vi.setConfig({ testTimeout: DEADLINE_MS + 10_000 });
const PARALLEL_GUESSES = 20;

const mailCode = async (
  { attempt }: ReturnedAttempt,
  email: string
): Promise<void> => {
  await sendSignInCode({
    attempt: await readAttempt(attempt.id),
    email,
    ip: null,
  });
};

const enter = async (
  { attempt, browserHash }: ReturnedAttempt,
  code: string,
  isWipeAcknowledged = false
) =>
  await submitSignInCode({
    found: {
      attempt: await readAttempt(attempt.id),
      provider: "yandex",
      browserHash,
    },
    code,
    isWipeAcknowledged,
    context: contextOf(),
  });

/** A connected service, an open consent screen, and two proposed changes. */
const seedIntegrations = async (userId: string): Promise<void> => {
  const [connection] = await db
    .insert(integrationConnection)
    .values({ userId, provider: "linear", sealedCredentials: "sealed" })
    .returning({ id: integrationConnection.id });
  await db.insert(integrationOAuthState).values({
    stateHash: hashToken(randomUUID()),
    userId,
    provider: "linear",
    sealedPayload: "sealed",
    expiresAt: new Date(Date.now() + HOUR_MS),
  });
  const chatId = randomUUID();
  await db
    .insert(chat)
    .values({ id: chatId, userId, title: "t", createdAt: new Date() });
  for (const status of ["pending", "succeeded"] as const) {
    await db.insert(integrationAction).values({
      userId,
      chatId,
      connectionId: connection.id,
      provider: "linear",
      toolName: "create",
      toolArguments: {},
      status,
      expiresAt: new Date(Date.now() + HOUR_MS),
    });
  }
};

const readIntegrations = async (userId: string) => ({
  connections: await db
    .select()
    .from(integrationConnection)
    .where(eq(integrationConnection.userId, userId)),
  openScreens: await db
    .select()
    .from(integrationOAuthState)
    .where(eq(integrationOAuthState.userId, userId)),
  actionStatuses: (
    await db
      .select({ status: integrationAction.status })
      .from(integrationAction)
      .where(eq(integrationAction.userId, userId))
  ).map((row) => row.status),
});

const wrongCodeFor = (code: string): string =>
  code === "000000" ? "111111" : "000000";

beforeAll(async () => {
  await seedCurrency();
});
afterEach(() => vi.restoreAllMocks());
afterAll(closeDatabaseConnection);

describe("taking over an unverified account", () => {
  const seedAttackedAccount = async () => {
    const email = uniqueEmail();
    const account = await seedAccount({
      email,
      password: "attackers-hash",
      resetPasswordToken: "attackers-reset",
      resetPasswordTokenExpiry: new Date(Date.now() + HOUR_MS),
      emailVerificationCode: "attackers-code",
      emailVerificationCodeExpiry: new Date(Date.now() + HOUR_MS),
      // An API sign-up: its welcome grant waits for the proven mailbox.
      signupPlatform: "ios",
    });
    await seedIntegrations(account.id);
    const attackerKey = {
      provider: "vk",
      providerUserId: randomUUID(),
    } as const;
    await insertIdentity(db, { ...attackerKey, userId: account.id, email });
    await issueTokenPair({
      userId: account.id,
      tokenVersion: account.tokenVersion,
      client: { platform: "ios", deviceName: "x", appVersion: "1" },
      ip: null,
      now: new Date(),
    });
    await db.insert(apiKey).values({
      userId: account.id,
      name: "attacker",
      keyHash: randomUUID(),
      keyPrefix: "sk-gipiti-abcd",
      keyLast4: "wxyz",
    });
    // A sign-in of the attacker that is in flight during the takeover.
    const inFlight = await seedReturnedAttempt({
      email: null,
      provider: "vk",
      providerUserId: attackerKey.providerUserId,
    });
    const owner = await findIdentityOwner(attackerKey);
    const attackerTicket = await issueTicket(db, {
      attemptId: inFlight.attempt.id,
      userId: account.id,
      tokenVersion: owner?.tokenVersion ?? -1,
    });

    return { email, account, attackerTicket };
  };

  it("changes nothing until the person has seen the warning", async () => {
    const mail = stubMail();
    const { email, account } = await seedAttackedAccount();
    const returned = await seedReturnedAttempt({ email });
    await mailCode(returned, email);

    const result = await enter(returned, mail.codes[0]);

    expect(result).toEqual({ status: "needs_confirmation" });
    const [unchanged] = await readAccount(email);
    expect(unchanged.password).toBe("attackers-hash");
    expect(unchanged.tokenVersion).toBe(account.tokenVersion);
    expect(
      (await readAttempt(returned.attempt.id)).codeVerifiedAt
    ).not.toBeNull();
  });

  it("ends everything the earlier holder had, in one go", async () => {
    const mail = stubMail();
    const { email, account, attackerTicket } = await seedAttackedAccount();
    const returned = await seedReturnedAttempt({ email });
    await mailCode(returned, email);

    const result = await enter(returned, mail.codes[0], true);

    const [taken] = await readAccount(email);
    expect(taken).toMatchObject({
      password: null,
      emailVerified: true,
      tokenVersion: account.tokenVersion + 1,
    });
    expect(taken).toMatchObject({
      resetPasswordToken: null,
      resetPasswordTokenExpiry: null,
      emailVerificationCode: null,
      emailVerificationCodeExpiry: null,
    });
    expect(await readIdentities(account.id)).toMatchObject([returned.key]);
    expect(await readIntegrations(account.id)).toEqual({
      connections: [],
      openScreens: [],
      actionStatuses: ["succeeded"],
    });
    const sessions = await db
      .select()
      .from(authSession)
      .where(eq(authSession.userId, account.id));
    expect(sessions).toHaveLength(1);
    expect(sessions.every((session) => session.revokedAt !== null)).toBe(true);
    const keys = await db
      .select()
      .from(apiKey)
      .where(eq(apiKey.userId, account.id));
    expect(keys).toHaveLength(1);
    expect(keys.every((key) => key.revokedAt !== null)).toBe(true);
    expect(await redeemTicket(attackerTicket)).toBeNull();
    // A takeover is no news to whoever just proved the mailbox.
    expect(mail.subjects.join()).not.toContain("подключён");
    expect(
      (await readTransactions(account.id)).map((row) => row.type).sort()
    ).toEqual(["email_bonus", "welcome"]);
    if (result.status !== "signed_in") {
      throw new Error(`expected a sign-in, got ${result.status}`);
    }
    expect((await redeemTicket(result.ticket))?.id).toBe(account.id);
  });

  it("keeps the password of a verified account", async () => {
    const mail = stubMail();
    const email = uniqueEmail();
    const account = await seedAccount({
      email,
      password: "own-hash",
      emailVerified: true,
    });
    const returned = await seedReturnedAttempt({ email });
    await mailCode(returned, email);

    await enter(returned, mail.codes[0]);

    const [linked] = await readAccount(email);
    expect(linked.password).toBe("own-hash");
    expect(linked.tokenVersion).toBe(account.tokenVersion);
    expect(await readIdentities(account.id)).toMatchObject([returned.key]);
    expect(mail.subjects).toContain("К аккаунту GIPITI подключён Яндекс ID");
  });
});

describe("the code", () => {
  it("allows five checks even when guesses come at once", async () => {
    const mail = stubMail();
    const email = uniqueEmail();
    await seedAccount({ email, emailVerified: true });
    const returned = await seedReturnedAttempt({ email });
    await mailCode(returned, email);
    const wrong = wrongCodeFor(mail.codes[0]);

    const results = await settleWithinDeadline(
      Promise.all(
        Array.from({ length: PARALLEL_GUESSES }, () => enter(returned, wrong))
      ),
      DEADLINE_MS
    );

    expect((await readAttempt(returned.attempt.id)).codeAttempts).toBe(5);
    expect(
      results.filter((result) => result.status === "invalid_code")
    ).toHaveLength(4);
    expect(await enter(returned, mail.codes[0])).toEqual({
      status: "too_many_attempts",
    });
  });

  it("never confirms another address than the one it was mailed to", async () => {
    const mail = stubMail();
    const victim = uniqueEmail();
    await seedAccount({ email: victim, emailVerified: true });
    const returned = await seedReturnedAttempt({ email: null });
    await mailCode(returned, uniqueEmail());
    await passCooldown(returned.attempt.id);
    await mailCode(returned, victim);

    const result = await enter(returned, mail.codes[0]);

    expect(result.status).toBe("invalid_code");
    expect(mail.codes).toHaveLength(2);
  });

  it("creates a verified account with both bonuses for a typed address", async () => {
    const mail = stubMail();
    const email = uniqueEmail();
    const returned = await seedReturnedAttempt({ email: null });
    await mailCode(returned, email);

    const result = await enter(returned, mail.codes[0]);

    const [account] = await readAccount(email);
    expect(result).toMatchObject({ status: "signed_in", isNewAccount: true });
    expect(account).toMatchObject({ password: null, emailVerified: true });
    expect(
      (await readTransactions(account.id)).map((row) => row.type).sort()
    ).toEqual(["email_bonus", "welcome"]);
    const [stored] = await db
      .select()
      .from(user)
      .where(eq(user.id, account.id));
    expect(stored.signupBonusWithheldReason).toBeNull();
  });
});
