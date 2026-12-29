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
import { authSession, signInAttempt } from "@/server/db/schema";
import { disconnectService } from "@/server/modules/auth/external/account/disconnect-service";
import { requestPasswordCode } from "@/server/modules/auth/external/account/request-password-code";
import { setFirstPassword } from "@/server/modules/auth/external/account/set-first-password";
import {
  insertIdentity,
  type ServiceAccountKey,
} from "@/server/modules/auth/external/queries/user-identities";
import { issueTokenPair } from "@/server/modules/auth/sessions";
import {
  closeDatabaseConnection,
  readTransactions,
  seedCurrency,
  settleWithinDeadline,
} from "@/tests/integration/helpers";
import {
  passCooldown,
  readAccount,
  readIdentities,
  seedAccount,
  stubMail,
  uniqueEmail,
} from "./sign-in-scenarios";

const DEADLINE_MS = 20_000;

// Above the deadline, so that hung work is reported as such and not as a slow
// test (vitest's own limit is 5 s).
vi.setConfig({ testTimeout: DEADLINE_MS + 10_000 });
const PASSWORD = "Str0ng!Passw0rd";

const seedServiceAccount = async (
  providers: ServiceAccountKey["provider"][],
  password: string | null = null
) => {
  const account = await seedAccount({ email: uniqueEmail(), password });
  for (const provider of providers) {
    await insertIdentity(db, {
      provider,
      providerUserId: randomUUID(),
      userId: account.id,
      email: null,
    });
  }

  return account;
};

const set = async (userId: string, code: string) =>
  await setFirstPassword({ userId, code, newPassword: PASSWORD, ip: null });

beforeAll(async () => {
  await seedCurrency();
});
afterEach(() => vi.restoreAllMocks());
afterAll(closeDatabaseConnection);

describe("disconnectService", () => {
  it("keeps the last way in when two disconnects come at once", async () => {
    const account = await seedServiceAccount(["yandex", "vk"]);

    const results = await settleWithinDeadline(
      Promise.all([
        disconnectService(account.id, "yandex"),
        disconnectService(account.id, "vk"),
      ]),
      DEADLINE_MS
    );

    expect(results.map((result) => result.status).sort()).toEqual([
      "disconnected",
      "last_method",
    ]);
    expect(await readIdentities(account.id)).toHaveLength(1);
  });

  it("removes the only service of an account with a password", async () => {
    const account = await seedServiceAccount(["vk"], "hash");

    expect(await disconnectService(account.id, "vk")).toEqual({
      status: "disconnected",
    });
    expect(await readIdentities(account.id)).toHaveLength(0);
  });
});

describe("the first password", () => {
  it("is set once on the code, proving the mailbox and ending sessions", async () => {
    const mail = stubMail();
    const account = await seedServiceAccount(["yandex"]);
    await issueTokenPair({
      userId: account.id,
      tokenVersion: account.tokenVersion,
      client: { platform: "ios", deviceName: "x", appVersion: "1" },
      ip: null,
      now: new Date(),
    });
    await requestPasswordCode({ userId: account.id, ip: null });

    const results = await settleWithinDeadline(
      Promise.all([
        set(account.id, mail.codes[0]),
        set(account.id, mail.codes[0]),
      ]),
      DEADLINE_MS
    );

    expect(
      results.filter((result) => result.status === "password_set")
    ).toHaveLength(1);
    const [stored] = await readAccount(account.email);
    expect(stored.password).not.toBeNull();
    expect(stored).toMatchObject({
      emailVerified: true,
      tokenVersion: account.tokenVersion + 1,
    });
    expect(await readIdentities(account.id)).toHaveLength(1);
    const sessions = await db
      .select()
      .from(authSession)
      .where(eq(authSession.userId, account.id));
    expect(sessions.every((session) => session.revokedAt !== null)).toBe(true);
    expect((await readTransactions(account.id)).map((row) => row.type)).toEqual(
      ["email_bonus"]
    );
  });

  it("is not set for an account that has one", async () => {
    const account = await seedServiceAccount([], "hash");

    expect(await requestPasswordCode({ userId: account.id, ip: null })).toEqual(
      { status: "password_already_set" }
    );
    expect(await set(account.id, "123456")).toEqual({
      status: "password_already_set",
    });
  });

  it("asks a minute between letters and allows five checks", async () => {
    const mail = stubMail();
    const account = await seedServiceAccount(["yandex"]);
    await requestPasswordCode({ userId: account.id, ip: null });

    const again = await requestPasswordCode({ userId: account.id, ip: null });
    const wrong = mail.codes[0] === "000000" ? "111111" : "000000";
    const checks = await settleWithinDeadline(
      Promise.all(Array.from({ length: 12 }, () => set(account.id, wrong))),
      DEADLINE_MS
    );

    expect(again.status).toBe("wait");
    expect(
      checks.filter((result) => result.status === "invalid_code")
    ).toHaveLength(4);
    expect(await set(account.id, mail.codes[0])).toEqual({
      status: "too_many_attempts",
    });
  });

  it("gives a new code an hour after the last letter, however often asked", async () => {
    const mail = stubMail();
    const account = await seedServiceAccount(["yandex"]);
    const ask = async () =>
      await requestPasswordCode({ userId: account.id, ip: null });
    const attemptOf = async () => {
      const [row] = await db
        .select()
        .from(signInAttempt)
        .where(eq(signInAttempt.userId, account.id));

      return row;
    };
    for (let letter = 0; letter < 5; letter += 1) {
      await ask();
      await passCooldown((await attemptOf()).id);
    }
    const spent = await attemptOf();

    expect(await ask()).not.toMatchObject({ status: "sent" });
    expect((await attemptOf()).expiresAt).toEqual(spent.expiresAt);

    // The hour passes.
    await db
      .update(signInAttempt)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(signInAttempt.id, spent.id));

    expect(await ask()).toMatchObject({ status: "sent" });
    expect(mail.codes).toHaveLength(6);
  });
});
