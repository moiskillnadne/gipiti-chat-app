/**
 * `createUser` writes the user, the balance row and the welcome grant in one
 * transaction, and every query must go through it (GIPITI-230). A query
 * through the global `db` inside the callback would commit apart from the rest
 * and take a second pool connection.
 *
 * The billing modules are real here; only the connection is replaced, by a
 * `db` whose direct queries throw and whose transaction answers from memory.
 * That the writes roll back together is covered on a real database, in
 * `__integration__/create-user.integration.test.ts`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { WELCOME_GRANT_MAJOR_UNITS } from "@/lib/billing/constants";
import { ChatSDKError } from "@/lib/errors";
import { balance, currency, user } from "@/server/db/schema";

type StoredRow = Record<string, unknown>;

type TransactionCallback = (tx: unknown) => Promise<unknown>;

const USER_ID = "11111111-1111-4111-8111-111111111111";
const EMAIL = "new.user@example.com";
const PASSWORD = "Password1!";
const RUB_MINOR_UNITS = 2;
const UNIQUE_VIOLATION = "23505";
const NO_SIGNALS = { ipKey: null, deviceId: null };
const DEVICE_ID = "22222222-2222-4222-8222-222222222222";

// Hoisted with the mock factories below, which run before this module's body.
const { state, rejectGlobalQuery, signalMocks } = vi.hoisted(() => ({
  signalMocks: {
    lockSignupKey: vi.fn(),
    hasSameMailbox: vi.fn(),
    hasDeviceAccount: vi.fn(),
    countAddressAccounts: vi.fn(),
  },
  state: {
    currencyRows: [] as StoredRow[],
    balanceRows: [] as StoredRow[],
    insertedUsers: [] as StoredRow[],
    insertedTransactions: [] as StoredRow[],
    userInsertError: null as Error | null,
    transactionInsertError: null as Error | null,
    openedTransactions: 0,
    openedSavepoints: 0,
  },
  rejectGlobalQuery: (): never => {
    throw new Error("A query ran through the global db inside a transaction");
  },
}));

const rowsOf = (table: unknown): StoredRow[] => {
  if (table === balance) {
    return state.balanceRows;
  }
  if (table === currency) {
    return state.currencyRows;
  }
  return [];
};

/** Answers `where / for / limit` chains with the table's rows. */
const buildSelectQuery = (rows: StoredRow[]) => {
  const query = {
    where: () => query,
    for: () => query,
    limit: async () => rows,
  };
  return query;
};

const insertUserRow = (values: StoredRow): StoredRow[] => {
  if (state.userInsertError) {
    throw state.userInsertError;
  }
  const row = { id: USER_ID, ...values };
  state.insertedUsers.push(row);
  return [row];
};

const insertTransactionRow = (values: StoredRow): StoredRow[] => {
  if (state.transactionInsertError) {
    throw state.transactionInsertError;
  }
  state.insertedTransactions.push(values);
  return [{ id: "txn-1" }];
};

const buildInsert = (table: unknown, values: StoredRow) => ({
  returning: async () =>
    table === user ? insertUserRow(values) : insertTransactionRow(values),
  onConflictDoNothing: (): Promise<void> => {
    if (table !== balance) {
      return Promise.reject(
        new Error("Only the balance insert may skip a conflict")
      );
    }
    state.balanceRows.push({
      subscriptionAmount: 0,
      topupAmount: 0,
      ...values,
    });
    return Promise.resolve();
  },
});

const buildTx = () => ({
  select: () => ({
    from: (table: unknown) => buildSelectQuery(rowsOf(table)),
  }),
  insert: (table: unknown) => ({
    values: (values: StoredRow) => buildInsert(table, values),
  }),
  update: () => ({
    set: (values: StoredRow) => ({
      where: (): Promise<void> => {
        Object.assign(state.balanceRows[0], values);
        return Promise.resolve();
      },
    }),
  }),
  // A transaction opened on a transaction is a savepoint.
  transaction: async (run: TransactionCallback) => {
    state.openedSavepoints += 1;
    return await run(buildTx());
  },
});

// What earlier sign-ups say is replaced; the query text is covered by the
// integration test.
vi.mock("@/server/modules/users/queries/signup-bonus-signals", () => ({
  lockSignupKey: signalMocks.lockSignupKey,
  hasOtherAccountWithCanonicalEmail: signalMocks.hasSameMailbox,
  hasRecentAccountWithDevice: signalMocks.hasDeviceAccount,
  countRecentEligibleAccountsFromAddress: signalMocks.countAddressAccounts,
}));

vi.mock("@/server/db/connection", () => ({
  db: {
    select: rejectGlobalQuery,
    insert: rejectGlobalQuery,
    update: rejectGlobalQuery,
    execute: rejectGlobalQuery,
    transaction: async (run: TransactionCallback) => {
      state.openedTransactions += 1;
      return await run(buildTx());
    },
  },
}));
// bcrypt is slow on purpose; the hash itself is not under test.
vi.mock("@/server/db/utils", () => ({
  generateHashedPassword: (password: string) => `hashed:${password}`,
}));

import {
  createUser,
  DuplicateEmailError,
} from "@/server/modules/users/queries/create-user";

/** The shape Drizzle gives a rejected insert: the driver error is the cause. */
const uniqueViolation = (): Error =>
  new Error("Failed query", {
    cause: Object.assign(new Error("duplicate key value"), {
      code: UNIQUE_VIOLATION,
    }),
  });

describe("createUser", () => {
  beforeEach(() => {
    state.currencyRows = [{ code: "RUB", minorUnits: RUB_MINOR_UNITS }];
    state.balanceRows = [];
    state.insertedUsers = [];
    state.insertedTransactions = [];
    state.userInsertError = null;
    state.transactionInsertError = null;
    state.openedTransactions = 0;
    state.openedSavepoints = 0;
    vi.clearAllMocks();
    signalMocks.hasSameMailbox.mockResolvedValue(false);
    signalMocks.hasDeviceAccount.mockResolvedValue(false);
    signalMocks.countAddressAccounts.mockResolvedValue(0);
  });

  it("writes the user, the balance row and the grant through one transaction", async () => {
    // Arrange
    const grantMinor = WELCOME_GRANT_MAJOR_UNITS * 10 ** RUB_MINOR_UNITS;

    // Act: any query through the global db would throw.
    const createdUser = await createUser(
      ` ${EMAIL.toUpperCase()} `,
      PASSWORD,
      undefined,
      undefined,
      NO_SIGNALS
    );

    // Assert
    expect(createdUser).toMatchObject({ id: USER_ID, email: EMAIL });
    expect(state.insertedUsers).toEqual([
      {
        id: USER_ID,
        email: EMAIL,
        password: `hashed:${PASSWORD}`,
        emailCanonical: EMAIL,
        signupIpKey: null,
        signupDeviceId: null,
        signupBonusWithheldReason: null,
      },
    ]);
    expect(state.balanceRows).toHaveLength(1);
    expect(state.balanceRows[0]).toMatchObject({
      userId: USER_ID,
      currencyCode: "RUB",
      subscriptionAmount: 0,
      topupAmount: grantMinor,
    });
    expect(state.insertedTransactions).toHaveLength(1);
    expect(state.insertedTransactions[0]).toMatchObject({
      userId: USER_ID,
      type: "welcome",
      pool: "topup",
      amount: grantMinor,
      currencyCode: "RUB",
      subscriptionBalanceAfter: 0,
      topupBalanceAfter: grantMinor,
    });
    // The credit is a savepoint of the one transaction, not a second one.
    expect(state.openedTransactions).toBe(1);
    expect(state.openedSavepoints).toBe(1);
  });

  it("stores UTM and registration geo on the user row", async () => {
    // Act
    await createUser(
      EMAIL,
      PASSWORD,
      {
        utmSource: "newsletter",
        utmMedium: "email",
        utmCampaign: "launch",
        utmContent: "header",
        utmTerm: "ai",
      },
      { country: "RU", region: "MOW", city: "Moscow", language: "ru" },
      NO_SIGNALS
    );

    // Assert
    expect(state.insertedUsers[0]).toMatchObject({
      utmSource: "newsletter",
      utmMedium: "email",
      utmCampaign: "launch",
      utmContent: "header",
      utmTerm: "ai",
      registrationCountry: "RU",
      registrationRegion: "MOW",
      registrationCity: "Moscow",
      registrationLanguage: "ru",
    });
  });

  it("stores the signals and takes the locks in order before reading them", async () => {
    // Act
    await createUser(EMAIL, PASSWORD, undefined, undefined, {
      ipKey: "203.0.113.7",
      deviceId: DEVICE_ID,
    });

    // Assert
    expect(
      signalMocks.lockSignupKey.mock.calls.map(([, kind]) => kind)
    ).toEqual(["mail", "device", "ip"]);
    expect(state.insertedUsers[0]).toMatchObject({
      signupIpKey: "203.0.113.7",
      signupDeviceId: DEVICE_ID,
      signupBonusWithheldReason: null,
    });
  });

  it("takes only the mailbox lock when there is no device and no address", async () => {
    // Act
    await createUser(EMAIL, PASSWORD, undefined, undefined, NO_SIGNALS);

    // Assert
    expect(signalMocks.lockSignupKey).toHaveBeenCalledTimes(1);
    expect(signalMocks.countAddressAccounts).not.toHaveBeenCalled();
    expect(signalMocks.hasDeviceAccount).not.toHaveBeenCalled();
  });

  it("creates the account without a grant when the mailbox is taken", async () => {
    // Arrange
    signalMocks.hasSameMailbox.mockResolvedValue(true);

    // Act
    await createUser(EMAIL, PASSWORD, undefined, undefined, NO_SIGNALS);

    // Assert
    expect(state.insertedUsers[0]).toMatchObject({
      signupBonusWithheldReason: "same_mailbox",
    });
    expect(state.insertedTransactions).toHaveLength(0);
    expect(state.balanceRows).toHaveLength(1);
    expect(state.balanceRows[0]).toMatchObject({ topupAmount: 0 });
  });

  it("withholds the grant at the address limit", async () => {
    // Arrange
    signalMocks.countAddressAccounts.mockResolvedValue(2);

    // Act
    await createUser(EMAIL, PASSWORD, undefined, undefined, {
      ipKey: "203.0.113.7",
      deviceId: null,
    });

    // Assert
    expect(state.insertedUsers[0]).toMatchObject({
      signupBonusWithheldReason: "address",
    });
    expect(state.insertedTransactions).toHaveLength(0);
  });

  it("sizes the grant with the currency's minor-unit exponent", async () => {
    // Arrange: a currency without minor units, read through the transaction.
    state.currencyRows = [{ code: "RUB", minorUnits: 0 }];

    // Act
    await createUser(EMAIL, PASSWORD, undefined, undefined, NO_SIGNALS);

    // Assert
    expect(state.insertedTransactions[0].amount).toBe(
      WELCOME_GRANT_MAJOR_UNITS
    );
  });

  it("throws DuplicateEmailError for a taken email and grants nothing", async () => {
    // Arrange
    state.userInsertError = uniqueViolation();

    // Act
    const attempt = createUser(
      EMAIL,
      PASSWORD,
      undefined,
      undefined,
      NO_SIGNALS
    );

    // Assert
    await expect(attempt).rejects.toBeInstanceOf(DuplicateEmailError);
    expect(state.balanceRows).toHaveLength(0);
    expect(state.insertedTransactions).toHaveLength(0);
  });

  it("does not call a referral-code collision a taken email", async () => {
    // Arrange
    state.userInsertError = new Error("Failed query", {
      cause: Object.assign(new Error("duplicate key value"), {
        code: UNIQUE_VIOLATION,
        constraint_name: "user_referral_code_unique_idx",
      }),
    });

    // Act
    const attempt = createUser(
      EMAIL,
      PASSWORD,
      undefined,
      undefined,
      NO_SIGNALS
    );

    // Assert
    await expect(attempt).rejects.toBeInstanceOf(ChatSDKError);
    await expect(attempt).rejects.not.toBeInstanceOf(DuplicateEmailError);
  });

  it("reports any other insert failure as a database error", async () => {
    // Arrange
    state.userInsertError = new Error("connection reset");

    // Act
    const attempt = createUser(
      EMAIL,
      PASSWORD,
      undefined,
      undefined,
      NO_SIGNALS
    );

    // Assert
    await expect(attempt).rejects.toBeInstanceOf(ChatSDKError);
    expect(state.balanceRows).toHaveLength(0);
    expect(state.insertedTransactions).toHaveLength(0);
  });

  it("rejects when the grant fails, so the transaction rolls back", async () => {
    // Arrange
    const grantFailure = new Error("grant insert failed");
    state.transactionInsertError = grantFailure;

    // Act
    const attempt = createUser(
      EMAIL,
      PASSWORD,
      undefined,
      undefined,
      NO_SIGNALS
    );

    // Assert: the error leaves the transaction callback, which is what makes
    // the driver roll the user insert back.
    await expect(attempt).rejects.toBe(grantFailure);
  });
});
