import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";

import { afterAll, beforeEach, describe, expect, it } from "vitest";

import {
  DEFAULT_CURRENCY_CODE,
  WELCOME_GRANT_MAJOR_UNITS,
} from "@/lib/billing/constants";
import { db } from "@/server/db/connection";
import { user } from "@/server/db/schema";
import { toRateLimitIpKey } from "@/server/http/client-ip";
import {
  SIGNUP_BONUS_ADDRESS_WINDOW_MS,
  type SignupSignals,
} from "@/server/modules/auth/signup-bonus-policy";
import {
  createUser,
  DuplicateEmailError,
} from "@/server/modules/users/queries/create-user";
import {
  closeDatabaseConnection,
  readBalance,
  readTransactions,
  readUsersByEmail,
  removeCurrency,
  resetMoneyTables,
  seedCurrency,
} from "@/tests/integration/helpers";

const PASSWORD = "Integration-Passw0rd!";
const NO_SIGNALS: SignupSignals = { ipKey: null, deviceId: null };
const NO_BONUS_STATE = {
  transactionTypes: [],
  topupAmount: 0,
};

type BonusState = {
  withheldReason: string | null;
  transactionTypes: string[];
  topupAmount: number;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const PARALLEL_SIGN_UPS = 4;

/** `seedCurrency` stores the test currency with two minor-unit digits. */
const WELCOME_GRANT_MINOR_UNITS = WELCOME_GRANT_MAJOR_UNITS * 100;

const PAID: BonusState = {
  withheldReason: null,
  transactionTypes: ["welcome"],
  topupAmount: WELCOME_GRANT_MINOR_UNITS,
};

const withheld = (reason: string): BonusState => ({
  ...NO_BONUS_STATE,
  withheldReason: reason,
});

const CANONICAL_GMAIL_PATTERN = /^john@gmail\.com$/;

/** SQLSTATE Postgres raises when a row points at a missing parent row. */
const FOREIGN_KEY_VIOLATION = "23503";

const MAX_CAUSE_DEPTH = 10;

const uniqueEmail = (): string => `signup-${randomUUID()}@example.test`;

/** SQLSTATE of a failed query: Drizzle keeps the driver error on `.cause`. */
const sqlStateOf = (error: unknown): string | undefined => {
  let current: unknown = error;

  for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth++) {
    if (!(current instanceof Error)) {
      return;
    }
    if ("code" in current && typeof current.code === "string") {
      return current.code;
    }
    current = current.cause;
  }
};

afterAll(async () => {
  await closeDatabaseConnection();
});

describe("createUser against a real database", () => {
  beforeEach(async () => {
    await resetMoneyTables();
    await seedCurrency();
  });

  it("creates the user, the balance row and the welcome grant together", async () => {
    // Arrange
    const email = uniqueEmail();

    // Act
    const createdUser = await createUser(
      email,
      PASSWORD,
      undefined,
      undefined,
      NO_SIGNALS
    );

    // Assert
    const storedUsers = await readUsersByEmail(email);
    expect(storedUsers).toHaveLength(1);
    expect(storedUsers[0].id).toBe(createdUser.id);
    expect(storedUsers[0].password).not.toBe(PASSWORD);

    expect(await readBalance(createdUser.id)).toMatchObject({
      currencyCode: DEFAULT_CURRENCY_CODE,
      subscriptionAmount: 0,
      topupAmount: WELCOME_GRANT_MINOR_UNITS,
    });

    const transactions = await readTransactions(createdUser.id);
    expect(transactions).toHaveLength(1);
    expect(transactions[0]).toMatchObject({
      type: "welcome",
      pool: "topup",
      amount: WELCOME_GRANT_MINOR_UNITS,
      currencyCode: DEFAULT_CURRENCY_CODE,
      subscriptionBalanceAfter: 0,
      topupBalanceAfter: WELCOME_GRANT_MINOR_UNITS,
    });
  });

  it("stores the email in its normalized form", async () => {
    // Arrange
    const normalizedEmail = uniqueEmail();

    // Act
    const createdUser = await createUser(
      `  ${normalizedEmail.toUpperCase()} `,
      PASSWORD,
      undefined,
      undefined,
      NO_SIGNALS
    );

    // Assert
    expect(createdUser.email).toBe(normalizedEmail);
    expect(await readUsersByEmail(normalizedEmail)).toHaveLength(1);
  });

  it("leaves no user behind when the grant cannot be written", async () => {
    // Arrange: without its `Currency` row the default currency cannot be
    // referenced, so the `Balance` insert that follows the `User` insert
    // violates the `currency_code` foreign key. That is the first write of the
    // grant, and it fails every time.
    const email = uniqueEmail();
    await removeCurrency(DEFAULT_CURRENCY_CODE);

    // Act
    const failure: unknown = await createUser(
      email,
      PASSWORD,
      undefined,
      undefined,
      NO_SIGNALS
    ).catch((error: unknown) => error);

    // Assert: the user insert had succeeded and was rolled back. `Balance` and
    // `Transaction` rows cannot outlive it: both reference the user.
    expect(sqlStateOf(failure)).toBe(FOREIGN_KEY_VIOLATION);
    expect(await readUsersByEmail(email)).toHaveLength(0);
  });

  it("lets the same email sign up after a failed attempt", async () => {
    // Arrange: a first attempt that fails on the grant (see the test above).
    const email = uniqueEmail();
    await removeCurrency(DEFAULT_CURRENCY_CODE);
    await createUser(email, PASSWORD, undefined, undefined, NO_SIGNALS).catch(
      (error: unknown) => error
    );
    await seedCurrency(DEFAULT_CURRENCY_CODE);

    // Act
    const createdUser = await createUser(
      email,
      PASSWORD,
      undefined,
      undefined,
      NO_SIGNALS
    );

    // Assert
    expect(await readUsersByEmail(email)).toHaveLength(1);
    expect((await readBalance(createdUser.id)).topupAmount).toBe(
      WELCOME_GRANT_MINOR_UNITS
    );
    expect(await readTransactions(createdUser.id)).toHaveLength(1);
  });

  it("throws DuplicateEmailError for a taken email and grants nothing more", async () => {
    // Arrange
    const email = uniqueEmail();
    const firstUser = await createUser(
      email,
      PASSWORD,
      undefined,
      undefined,
      NO_SIGNALS
    );

    // Act
    const secondAttempt = createUser(
      email.toUpperCase(),
      PASSWORD,
      undefined,
      undefined,
      NO_SIGNALS
    );

    // Assert
    await expect(secondAttempt).rejects.toBeInstanceOf(DuplicateEmailError);
    expect(await readUsersByEmail(email)).toHaveLength(1);
    expect((await readBalance(firstUser.id)).topupAmount).toBe(
      WELCOME_GRANT_MINOR_UNITS
    );
    expect(await readTransactions(firstUser.id)).toHaveLength(1);
  });

  it("lets one of two concurrent sign-ups with the same email through", async () => {
    // Arrange
    const email = uniqueEmail();

    // Act: the second insert waits on the unique index until the first
    // transaction commits, then fails.
    const outcomes = await Promise.allSettled([
      createUser(email, PASSWORD, undefined, undefined, NO_SIGNALS),
      createUser(email, PASSWORD, undefined, undefined, NO_SIGNALS),
    ]);

    // Assert
    const fulfilled = outcomes.filter(({ status }) => status === "fulfilled");
    const rejected = outcomes.filter(
      (outcome): outcome is PromiseRejectedResult =>
        outcome.status === "rejected"
    );
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(DuplicateEmailError);

    const storedUsers = await readUsersByEmail(email);
    expect(storedUsers).toHaveLength(1);
    expect(await readTransactions(storedUsers[0].id)).toHaveLength(1);
  });
});

describe("the new-user bonus decision against a real database", () => {
  beforeEach(async () => {
    await resetMoneyTables();
    await seedCurrency();
  });

  const signUp = (
    email: string,
    signals: SignupSignals
  ): ReturnType<typeof createUser> =>
    createUser(email, PASSWORD, undefined, undefined, signals);

  /** What the account was given, read back from the database. */
  const readBonusState = async (userId: string): Promise<BonusState> => {
    const [stored] = await db.select().from(user).where(eq(user.id, userId));

    return {
      withheldReason: stored.signupBonusWithheldReason,
      transactionTypes: (await readTransactions(userId)).map(
        (entry) => entry.type
      ),
      topupAmount: (await readBalance(userId)).topupAmount,
    };
  };

  const backdate = async (userId: string, ageMs: number): Promise<void> => {
    await db
      .update(user)
      .set({ createdAt: new Date(Date.now() - ageMs) })
      .where(eq(user.id, userId));
  };

  it("stores the signals on the account", async () => {
    // Arrange
    const deviceId = randomUUID();

    // Act
    const created = await signUp(`Jo.hn+x-${randomUUID()}@Gmail.com`, {
      ipKey: "203.0.113.7",
      deviceId,
    });

    // Assert
    const [stored] = await db
      .select()
      .from(user)
      .where(eq(user.id, created.id));
    expect(stored).toMatchObject({
      signupIpKey: "203.0.113.7",
      signupDeviceId: deviceId,
      signupBonusWithheldReason: null,
    });
    expect(stored.emailCanonical).toMatch(CANONICAL_GMAIL_PATTERN);
  });

  it("pays two sign-ups from one address and withholds the third", async () => {
    // Arrange
    const signals = { ipKey: "203.0.113.7", deviceId: null };

    // Act
    const first = await signUp(uniqueEmail(), signals);
    const second = await signUp(uniqueEmail(), signals);
    const third = await signUp(uniqueEmail(), signals);

    // Assert
    expect(await readBonusState(first.id)).toEqual(PAID);
    expect(await readBonusState(second.id)).toEqual(PAID);
    expect(await readBonusState(third.id)).toEqual(withheld("address"));
  });

  it("does not count a withheld account, so the window is not extended", async () => {
    // Arrange
    const signals = { ipKey: "203.0.113.8", deviceId: null };
    const first = await signUp(uniqueEmail(), signals);
    const second = await signUp(uniqueEmail(), signals);
    // Two withheld accounts: counting them would reach the limit by themselves.
    await signUp(uniqueEmail(), signals);
    await signUp(uniqueEmail(), signals);

    // Act: the two paid accounts age out; the two withheld ones do not count
    await backdate(first.id, SIGNUP_BONUS_ADDRESS_WINDOW_MS + 1000);
    await backdate(second.id, SIGNUP_BONUS_ADDRESS_WINDOW_MS + 1000);
    const fifth = await signUp(uniqueEmail(), signals);

    // Assert
    expect(await readBonusState(fifth.id)).toEqual(PAID);
  });

  it("shares one key between two IPv6 addresses of the same /64", async () => {
    // Arrange
    const keyOf = (ip: string): string => toRateLimitIpKey(ip);
    const first = await signUp(uniqueEmail(), {
      ipKey: keyOf("2001:db8:1:2::1"),
      deviceId: null,
    });
    const second = await signUp(uniqueEmail(), {
      ipKey: keyOf("2001:db8:1:2:aaaa::2"),
      deviceId: null,
    });

    // Act
    const third = await signUp(uniqueEmail(), {
      ipKey: keyOf("2001:db8:1:2:ffff::3"),
      deviceId: null,
    });

    // Assert
    expect(await readBonusState(first.id)).toEqual(PAID);
    expect(await readBonusState(second.id)).toEqual(PAID);
    expect(await readBonusState(third.id)).toEqual(withheld("address"));
  });

  it("counts accounts made a few days ago", async () => {
    // Arrange
    const signals = { ipKey: "203.0.113.11", deviceId: null };
    const first = await signUp(uniqueEmail(), signals);
    const second = await signUp(uniqueEmail(), signals);
    await backdate(first.id, 5 * DAY_MS);
    await backdate(second.id, 3 * DAY_MS);

    // Act
    const third = await signUp(uniqueEmail(), signals);

    // Assert
    expect(await readBonusState(third.id)).toEqual(withheld("address"));
  });

  it("does not count an account made before the address window", async () => {
    // Arrange
    const signals = { ipKey: "203.0.113.9", deviceId: null };
    const first = await signUp(uniqueEmail(), signals);
    const second = await signUp(uniqueEmail(), signals);
    await backdate(first.id, SIGNUP_BONUS_ADDRESS_WINDOW_MS + 1000);
    await backdate(second.id, SIGNUP_BONUS_ADDRESS_WINDOW_MS + 1000);

    // Act
    const third = await signUp(uniqueEmail(), signals);

    // Assert
    expect(await readBonusState(third.id)).toEqual(PAID);
  });

  it("withholds a repeat from the same device within 30 days", async () => {
    // Arrange
    const deviceId = randomUUID();
    const first = await signUp(uniqueEmail(), { ipKey: null, deviceId });

    // Act
    const second = await signUp(uniqueEmail(), {
      ipKey: "198.51.100.1",
      deviceId,
    });

    // Assert
    expect(await readBonusState(first.id)).toEqual(PAID);
    expect(await readBonusState(second.id)).toEqual(withheld("device"));
  });

  it("forgets a device after 30 days", async () => {
    // Arrange
    const deviceId = randomUUID();
    const first = await signUp(uniqueEmail(), { ipKey: null, deviceId });
    await backdate(first.id, 31 * DAY_MS);

    // Act
    const second = await signUp(uniqueEmail(), { ipKey: null, deviceId });

    // Assert
    expect(await readBonusState(second.id)).toEqual(PAID);
  });

  it("withholds a dotted and tagged variant of a Gmail mailbox", async () => {
    // Arrange
    const local = `john${randomUUID().replaceAll("-", "")}`;
    const first = await signUp(`${local}@gmail.com`, NO_SIGNALS);

    // Act
    const dotted = await signUp(
      `${local.slice(0, 3)}.${local.slice(3)}+x@gmail.com`,
      NO_SIGNALS
    );

    // Assert
    expect(await readBonusState(first.id)).toEqual(PAID);
    expect(await readBonusState(dotted.id)).toEqual(withheld("same_mailbox"));
  });

  it("skips the address check for an unknown address", async () => {
    // Act
    const accounts = await Promise.all([
      signUp(uniqueEmail(), NO_SIGNALS),
      signUp(uniqueEmail(), NO_SIGNALS),
      signUp(uniqueEmail(), NO_SIGNALS),
    ]);

    // Assert
    for (const account of accounts) {
      expect(await readBonusState(account.id)).toEqual(PAID);
    }
  });

  it("pays at most two of several parallel sign-ups from one address", async () => {
    // Act
    const accounts = await Promise.all(
      Array.from({ length: PARALLEL_SIGN_UPS }, () =>
        signUp(uniqueEmail(), { ipKey: "203.0.113.10", deviceId: null })
      )
    );

    // Assert
    const paid = await Promise.all(
      accounts.map(async ({ id }) => (await readTransactions(id)).length)
    );
    expect(paid.filter((count) => count === 1)).toHaveLength(2);
    expect(paid.filter((count) => count === 0)).toHaveLength(
      PARALLEL_SIGN_UPS - 2
    );
  });

  it("pays only one of several parallel dotted variants of one Gmail mailbox", async () => {
    // Arrange
    const local = `abcdef${randomUUID().replaceAll("-", "")}`;
    const variants = Array.from(
      { length: PARALLEL_SIGN_UPS + 1 },
      (_, index) => `${local.slice(0, index + 1)}.${local.slice(index + 1)}`
    );

    // Act: distinct addresses and no device, so only the mailbox lock helps
    const accounts = await Promise.all(
      variants.map((variant, index) =>
        signUp(`${variant}@gmail.com`, {
          ipKey: `198.51.100.${index + 1}`,
          deviceId: null,
        })
      )
    );

    // Assert
    const states = await Promise.all(
      accounts.map(({ id }) => readBonusState(id))
    );
    expect(
      states.filter((state) => state.withheldReason === null)
    ).toHaveLength(1);
    expect(
      states.filter((state) => state.withheldReason === "same_mailbox")
    ).toHaveLength(variants.length - 1);
  });

  it("pays only one of several parallel sign-ups from one device", async () => {
    // Arrange
    const deviceId = randomUUID();

    // Act
    const accounts = await Promise.all(
      Array.from({ length: PARALLEL_SIGN_UPS + 1 }, (_, index) =>
        signUp(uniqueEmail(), { ipKey: `198.51.100.${index + 50}`, deviceId })
      )
    );

    // Assert
    const states = await Promise.all(
      accounts.map(({ id }) => readBonusState(id))
    );
    expect(
      states.filter((state) => state.withheldReason === null)
    ).toHaveLength(1);
    expect(
      states.filter((state) => state.withheldReason === "device")
    ).toHaveLength(PARALLEL_SIGN_UPS);
  });
});
