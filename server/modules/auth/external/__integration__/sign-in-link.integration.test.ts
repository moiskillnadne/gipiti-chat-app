import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { db } from "@/server/db/connection";
import { signInAttempt, user } from "@/server/db/schema";
import { linkService } from "@/server/modules/auth/external/link-service";
import {
  closeDatabaseConnection,
  settleWithinDeadline,
} from "@/tests/integration/helpers";
import {
  readIdentities,
  seedAccount,
  stubMail,
  uniqueEmail,
} from "./sign-in-scenarios";

const DEADLINE_MS = 20_000;

// Above the deadline, so that hung work is reported as such and not as a slow
// test (vitest's own limit is 5 s).
vi.setConfig({ testTimeout: DEADLINE_MS + 10_000 });
const HOUR_MS = 60 * 60 * 1000;

const seedLink = async (userId: string, accountTokenVersion: number) => {
  const [attempt] = await db
    .insert(signInAttempt)
    .values({
      purpose: "link",
      provider: "yandex",
      userId,
      accountTokenVersion,
      expiresAt: new Date(Date.now() + HOUR_MS),
    })
    .returning();

  return attempt;
};

const newKey = () =>
  ({ provider: "yandex", providerUserId: randomUUID() }) as const;

const link = async (userId: string, key = newKey(), version = 0) =>
  await linkService({
    attempt: await seedLink(userId, version),
    key,
    email: null,
  });

const newAccount = async (emailVerified = true) =>
  await seedAccount({
    email: uniqueEmail(),
    password: "hash",
    emailVerified,
  });

let mail: ReturnType<typeof stubMail>;

beforeEach(() => {
  mail = stubMail();
});
afterEach(() => vi.restoreAllMocks());
afterAll(closeDatabaseConnection);

describe("linkService", () => {
  it("links once, and linking the same again is a success", async () => {
    const account = await newAccount();
    const key = newKey();

    expect(await link(account.id, key)).toEqual({ status: "linked" });
    expect(await link(account.id, key)).toEqual({ status: "linked" });
    expect(await readIdentities(account.id)).toHaveLength(1);
    expect(mail.subjects).toEqual(["К аккаунту GIPITI подключён Яндекс ID"]);
  });

  it("writes to nobody whose address is not confirmed", async () => {
    const account = await newAccount(false);

    expect(await link(account.id)).toEqual({ status: "linked" });
    expect(mail.subjects).toEqual([]);
  });

  it("refuses a service account of someone else, and a second of one service", async () => {
    const owner = await newAccount();
    const other = await newAccount();
    const key = newKey();
    await link(owner.id, key);

    expect(await link(other.id, key)).toMatchObject({ code: "taken" });
    expect(await link(owner.id)).toMatchObject({ code: "already_connected" });
  });

  it("lets one of two accounts win a parallel link", async () => {
    const accounts = [await newAccount(), await newAccount()];
    const key = newKey();

    const results = await settleWithinDeadline(
      Promise.all(accounts.map((account) => link(account.id, key))),
      DEADLINE_MS
    );

    expect(results.map((result) => result.status).sort()).toEqual([
      "link_failed",
      "linked",
    ]);
  });

  it("finishes nothing that was in flight when the version moved", async () => {
    const account = await newAccount();
    await db
      .update(user)
      .set({ tokenVersion: sql`${user.tokenVersion} + 1` })
      .where(eq(user.id, account.id));

    expect(await link(account.id)).toMatchObject({ code: "unavailable" });
    expect(await readIdentities(account.id)).toHaveLength(0);
  });
});
