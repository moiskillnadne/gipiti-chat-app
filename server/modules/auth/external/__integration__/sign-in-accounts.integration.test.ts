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
import { signInAttempt } from "@/server/db/schema";
import {
  type ReturnResolution,
  resolveReturn,
} from "@/server/modules/auth/external/resolve-return";
import { redeemTicket } from "@/server/modules/auth/external/tickets";
import { hashToken } from "@/server/modules/auth/reset-token";
import { updateUserPassword } from "@/server/modules/users/queries/update-user-password";
import {
  closeDatabaseConnection,
  readTransactions,
  seedCurrency,
  settleWithinDeadline,
} from "@/tests/integration/helpers";
import {
  contextOf,
  readAccount,
  readIdentities,
  seedReturnedAttempt,
  uniqueEmail,
} from "./sign-in-scenarios";

// The sign-up flag reads the request's headers and cookies, and there is no
// request here. The flag then answers its default: sign-up open.
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers()),
  cookies: () => Promise.resolve({ get: () => null, getAll: () => [] }),
}));

const DEADLINE_MS = 20_000;

// Above the deadline, so that hung work is reported as such and not as a slow
// test (vitest's own limit is 5 s).
vi.setConfig({ testTimeout: DEADLINE_MS + 10_000 });

const ticketOf = (resolution: ReturnResolution): string => {
  if (resolution.status !== "signed_in") {
    throw new Error(`expected a sign-in, got ${resolution.status}`);
  }

  return resolution.ticket;
};

const signUp = async (email: string, providerUserId?: string) => {
  const returned = await seedReturnedAttempt({ email, providerUserId });
  const resolution = await resolveReturn({
    attempt: returned.attempt,
    key: returned.key,
    context: contextOf(),
  });

  return { ...returned, resolution };
};

const welcomeGrants = async (userId: string): Promise<number> =>
  (await readTransactions(userId)).filter((row) => row.type === "welcome")
    .length;

beforeAll(async () => {
  await seedCurrency();
});
afterEach(() => vi.restoreAllMocks());
afterAll(closeDatabaseConnection);

describe("registration through a service", () => {
  it("creates an account without a password, unverified, with the welcome grant", async () => {
    const email = uniqueEmail();

    const { resolution, key } = await signUp(email);

    const [account] = await readAccount(email);
    expect(resolution).toMatchObject({ isNewAccount: true });
    expect(account.password).toBeNull();
    expect(account.emailVerified).toBe(false);
    expect(await readIdentities(account.id)).toMatchObject([key]);
    expect(await welcomeGrants(account.id)).toBe(1);
    expect((await redeemTicket(ticketOf(resolution)))?.id).toBe(account.id);
  });

  it("gives two returns of one new person at once one account and one grant", async () => {
    const email = uniqueEmail();
    const providerUserId = `twice-${email}`;

    const [first, second] = await settleWithinDeadline(
      Promise.all([
        signUp(email, providerUserId),
        signUp(email, providerUserId),
      ]),
      DEADLINE_MS
    );

    const accounts = await readAccount(email);
    expect(accounts).toHaveLength(1);
    expect(await welcomeGrants(accounts[0].id)).toBe(1);
    expect(await readIdentities(accounts[0].id)).toHaveLength(1);
    for (const { resolution } of [first, second]) {
      expect((await redeemTicket(ticketOf(resolution)))?.id).toBe(
        accounts[0].id
      );
    }
  });

  it("withholds the bonus from a repeated device", async () => {
    const context = contextOf({ deviceId: crypto.randomUUID() });
    const emails = [uniqueEmail(), uniqueEmail()];

    for (const email of emails) {
      const returned = await seedReturnedAttempt({ email });
      await resolveReturn({
        attempt: returned.attempt,
        key: returned.key,
        context,
      });
    }

    const [second] = await readAccount(emails[1]);
    expect(second.signupBonusWithheldReason).toBe("device");
    expect(await welcomeGrants(second.id)).toBe(0);
  });

  it("withholds the bonus from the third account of one address", async () => {
    const context = contextOf({ ip: "198.51.100.77" });
    const emails = [uniqueEmail(), uniqueEmail(), uniqueEmail()];

    for (const email of emails) {
      const returned = await seedReturnedAttempt({ email });
      await resolveReturn({
        attempt: returned.attempt,
        key: returned.key,
        context,
      });
    }

    const [third] = await readAccount(emails[2]);
    expect(third.signupBonusWithheldReason).toBe("address");
  });
});

describe("the ticket", () => {
  it("opens one session when used twice at once", async () => {
    const { resolution } = await signUp(uniqueEmail());
    const ticket = ticketOf(resolution);

    const accounts = await Promise.all([
      redeemTicket(ticket),
      redeemTicket(ticket),
    ]);

    expect(accounts.filter(Boolean)).toHaveLength(1);
  });

  it("opens nothing after a password reset, which also unlinks", async () => {
    const email = uniqueEmail();
    const { resolution } = await signUp(email);
    const [account] = await readAccount(email);

    await updateUserPassword({ userId: account.id, hashedPassword: "new" });

    expect(await redeemTicket(ticketOf(resolution))).toBeNull();
    expect(await readIdentities(account.id)).toHaveLength(0);
  });

  it("keeps the identities on a plain password change", async () => {
    const email = uniqueEmail();
    await signUp(email);
    const [account] = await readAccount(email);

    await updateUserPassword({
      userId: account.id,
      hashedPassword: "new",
      shouldKeepApiKeys: true,
    });

    expect(await readIdentities(account.id)).toHaveLength(1);
  });

  it("opens nothing once it has expired", async () => {
    const { resolution } = await signUp(uniqueEmail());
    const ticket = ticketOf(resolution);
    await db
      .update(signInAttempt)
      .set({ ticketExpiresAt: new Date(Date.now() - 1000) })
      .where(eq(signInAttempt.ticketHash, hashToken(ticket)));

    expect(await redeemTicket(ticket)).toBeNull();
  });
});
