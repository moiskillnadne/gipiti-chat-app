import { eq } from "drizzle-orm";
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
import { balance, emailSend, transaction, user } from "@/server/db/schema";
import { isAppPageEnabled } from "@/server/flags";
import { setSubscription } from "@/server/modules/email-preferences/set-subscription";
import { runLifecycleEmails } from "@/server/modules/lifecycle-emails/run-lifecycle-emails";
import {
  closeDatabaseConnection,
  resetMoneyTables,
  seedCurrency,
} from "@/tests/integration/helpers";
import {
  daysAgo,
  readSends,
  readState,
  seedAccount,
  stubResend,
  TIPS_TIME,
} from "./letters-fixtures";

// The job trusts only an answer of a connected flag service, which is outside
// the process: its client stands in here, our own modules are not replaced.
const evaluateFlag = vi.hoisted(() => vi.fn());
vi.mock("@vercel/flags-core", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  flagsClient: { evaluate: evaluateFlag },
}));

const stubLettersFlag = (
  read: () => Promise<boolean> = () => Promise.resolve(true)
): void => {
  evaluateFlag.mockReset().mockImplementation(async () => ({
    value: await read(),
    metrics: { connectionState: "connected" },
  }));
};

const DAY_MS = 86_400_000;
const minutesLater = (minutes: number): void => {
  vi.setSystemTime(new Date(Date.now() + minutes * 60_000));
};
const newAccount = (): Promise<string> => seedAccount();
/** A subscriber that letter 2 is due to. */
const subscriber = (): Promise<string> =>
  seedAccount({ state: {}, isSubscribed: true });
const alertKeys = (): string[] =>
  vi
    .mocked(console.error)
    .mock.calls.filter(([label]) => label === "[ops-alert]")
    .map(([, details]) => (details as { key: string }).key);

describe("the job of the letters against a real database", () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(TIPS_TIME);
    vi.stubEnv("RESEND_BASE_URL", "http://127.0.0.1:4599");
    stubLettersFlag();
    vi.spyOn(isAppPageEnabled, "run").mockResolvedValue(false);
    for (const level of ["log", "info", "warn", "error"] as const) {
      vi.spyOn(console, level).mockReturnValue(undefined);
    }
    await resetMoneyTables();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  it("sends the welcome letter once, and nothing new on a second run", async () => {
    const userId = await newAccount();
    const requests = stubResend();

    const first = await runLifecycleEmails();
    minutesLater(10);
    await runLifecycleEmails();

    expect(first).toMatchObject({ decided: 1, sent: { welcome: 1 } });
    expect(requests.map(({ idempotencyKey }) => idempotencyKey)).toEqual([
      `welcome:${userId}`,
    ]);
    expect(requests[0].headers).toBeUndefined();
    await expect(readSends(userId)).resolves.toMatchObject([
      { status: "sent", attempts: 1, errorCode: null },
    ]);
  });

  it("sends a tip with the one-click headers, and no second one in 3 days", async () => {
    const userId = await subscriber();
    const requests = stubResend();

    await runLifecycleEmails();
    vi.setSystemTime(new Date(TIPS_TIME.getTime() + 2 * DAY_MS));
    await runLifecycleEmails();

    expect(requests).toHaveLength(1);
    expect(requests[0].idempotencyKey).toBe(`models:${userId}`);
    expect(requests[0].headers?.["List-Unsubscribe"]).toContain(
      "/api/email/unsubscribe?token="
    );
  });

  it("writes nothing with the flag unreadable", async () => {
    const userId = await newAccount();
    await newAccount();
    stubLettersFlag(() => Promise.reject(new Error("no such flag")));
    const requests = stubResend();

    const result = await runLifecycleEmails();

    expect(result).toMatchObject({ decided: 0, failedCount: 0 });
    expect(requests).toEqual([]);
    await expect(readState(userId)).resolves.toBeUndefined();
    expect(evaluateFlag).toHaveBeenCalledTimes(1);
    expect(alertKeys()).toEqual([]);
  });

  it("notes an account with no series while the flag is off", async () => {
    const userId = await newAccount();
    const withheld = await seedAccount({
      user: { signupBonusWithheldReason: "device" },
    });
    stubLettersFlag(() => Promise.resolve(false));
    const requests = stubResend();

    await runLifecycleEmails();

    expect(requests).toEqual([]);
    for (const id of [userId, withheld]) {
      await expect(readState(id)).resolves.toMatchObject({
        seriesStartedAt: null,
      });
    }
  });

  it("retries a claim left by a crash with the same key, then gives it up", async () => {
    const fresh = await seedAccount({
      state: { seriesStartedAt: TIPS_TIME },
    });
    const old = await seedAccount({ state: { seriesStartedAt: daysAgo(2) } });
    for (const [userId, createdAt] of [
      [fresh, daysAgo(0.01)],
      [old, daysAgo(1.1)],
    ] as const) {
      await db.insert(emailSend).values({
        userId,
        kind: "welcome",
        dedupeKey: `welcome:${userId}`,
        status: "claimed",
        attempts: 1,
        createdAt,
      });
    }
    const requests = stubResend();

    const result = await runLifecycleEmails();

    expect(requests.map(({ idempotencyKey }) => idempotencyKey)).toEqual([
      `welcome:${fresh}`,
    ]);
    expect(result).toMatchObject({ failedCount: 1 });
    await expect(readSends(old)).resolves.toMatchObject([{ status: "failed" }]);
    await expect(readSends(fresh)).resolves.toMatchObject([
      { status: "sent", attempts: 2 },
    ]);
  });

  it("gives a letter up after 5 attempts, each after a longer wait", async () => {
    const userId = await newAccount();
    const requests = stubResend(() => ({
      status: 500,
      name: "internal_server_error",
    }));
    const callsAt: number[] = [];

    for (let minute = 0; minute <= 600; minute += 10) {
      vi.setSystemTime(new Date(TIPS_TIME.getTime() + minute * 60_000));
      const before = requests.length;
      await runLifecycleEmails();
      if (requests.length > before) {
        callsAt.push(minute);
      }
    }

    expect(callsAt).toEqual([0, 10, 40, 160, 520]);
    await expect(readSends(userId)).resolves.toMatchObject([
      { status: "failed", attempts: 5, errorCode: "internal_server_error" },
    ]);
  }, 60_000);

  it("stops after 3 calls with no answer and loses nothing to 40 minutes of it", async () => {
    await Promise.all(Array.from({ length: 5 }, newAccount));
    let isDown = true;
    const requests = stubResend(() =>
      isDown ? { status: 503, name: "application_error" } : "ok"
    );

    await runLifecycleEmails();
    expect(requests).toHaveLength(3);

    for (let minute = 10; minute <= 100; minute += 10) {
      vi.setSystemTime(new Date(TIPS_TIME.getTime() + minute * 60_000));
      isDown = minute < 40;
      await runLifecycleEmails();
    }

    const sends = await readSends();
    expect(sends.map(({ status }) => status)).toEqual(
      new Array(5).fill("sent")
    );
  }, 60_000);

  it("counts the day in UTC, the day of Resend's quota", async () => {
    await Promise.all(Array.from({ length: 50 }, newAccount));
    const requests = stubResend();
    await runLifecycleEmails();
    const late = await newAccount();

    // 00:05 in Moscow is still the same UTC day.
    vi.setSystemTime(new Date("2027-03-20T21:05:00Z"));
    await runLifecycleEmails();
    expect(requests).toHaveLength(50);

    vi.setSystemTime(new Date("2027-03-21T00:05:00Z"));
    await runLifecycleEmails();

    expect(requests.at(-1)?.idempotencyKey).toBe(`welcome:${late}`);
    expect(requests).toHaveLength(51);
  }, 120_000);

  it("keeps room for welcomes: letters 2-5 stop at 35 a day", async () => {
    await Promise.all(Array.from({ length: 37 }, subscriber));
    const requests = stubResend();

    await runLifecycleEmails();
    expect(requests).toHaveLength(35);

    await newAccount();
    minutesLater(10);
    await runLifecycleEmails();

    expect(requests).toHaveLength(36);
  }, 120_000);

  it("sends no welcome to a stopped address", async () => {
    await seedAccount({
      state: { seriesStartedAt: TIPS_TIME, stoppedAt: TIPS_TIME },
    });
    const requests = stubResend();

    await runLifecycleEmails();

    expect(requests).toEqual([]);
  });

  it("counts a charged turn of a deleted chat as writing, not an API call", async () => {
    await seedCurrency();
    const history = {
      state: {},
      isSubscribed: true,
      balanceMinor: 2000,
      lastMessageAt: daysAgo(40),
    };
    const chatting = await seedAccount(history);
    const apiOnly = await seedAccount(history);
    const charge = {
      type: "usage_debit" as const,
      currencyCode: "RUB",
      pool: "topup" as const,
      amount: -100,
      subscriptionBalanceAfter: 0,
      topupBalanceAfter: 2000,
      createdAt: daysAgo(1),
    };
    await db.insert(transaction).values([
      { ...charge, userId: chatting },
      {
        ...charge,
        userId: apiOnly,
        referenceType: "gateway_generation",
        referenceId: "generation-1",
      },
    ]);
    const requests = stubResend();

    await runLifecycleEmails();

    // The low balance is answered only where the user wrote lately.
    expect(requests.map(({ idempotencyKey }) => idempotencyKey).sort()).toEqual(
      [`models:${apiOnly}`, `saving:${chatting}`].sort()
    );
  });

  it("stops at 50 letters a day and sends the rest the next day", async () => {
    await Promise.all(Array.from({ length: 52 }, newAccount));
    const requests = stubResend();

    await runLifecycleEmails();
    minutesLater(10);
    await runLifecycleEmails();
    expect(requests).toHaveLength(50);
    await expect(readSends()).resolves.toHaveLength(50);

    minutesLater(24 * 60);
    await runLifecycleEmails();

    expect(requests).toHaveLength(52);
  }, 120_000);

  it("sends one letter once when two runs meet", async () => {
    await newAccount();
    await subscriber();
    const requests = stubResend();

    await Promise.all([runLifecycleEmails(), runLifecycleEmails()]);

    expect(requests).toHaveLength(2);
    expect(new Set(requests.map(({ to }) => to)).size).toBe(2);
  });

  it("stops the run at the quota, alerts once and waits for the next UTC day", async () => {
    await newAccount();
    await newAccount();
    let isRefusing = true;
    const requests = stubResend(() =>
      isRefusing ? { status: 429, name: "daily_quota_exceeded" } : "ok"
    );

    await runLifecycleEmails();
    minutesLater(10);
    await runLifecycleEmails();

    expect(requests).toHaveLength(1);
    expect(alertKeys()).toEqual(["lifecycle-emails-quota"]);
    await expect(readSends()).resolves.toMatchObject([
      { status: "claimed", attempts: 0, errorCode: "daily_quota_exceeded" },
    ]);

    isRefusing = false;
    vi.setSystemTime(new Date("2027-03-21T00:05:00Z"));
    await runLifecycleEmails();

    expect(requests).toHaveLength(3);
    await expect(readSends()).resolves.toMatchObject([
      { status: "sent" },
      { status: "sent" },
    ]);
  });

  it("stops after 3 refusals in a row and loses none of those letters", async () => {
    await Promise.all(Array.from({ length: 5 }, newAccount));
    let isRefusing = true;
    const requests = stubResend(() =>
      isRefusing ? { status: 400, name: "validation_error" } : "ok"
    );

    const refused = await runLifecycleEmails();

    expect(requests).toHaveLength(3);
    expect(refused).toMatchObject({ failedCount: 0 });
    expect(alertKeys()).toEqual(["lifecycle-emails-refused"]);

    isRefusing = false;
    minutesLater(10);
    await runLifecycleEmails();

    const sends = await readSends();
    expect(sends.map(({ status }) => status)).toEqual(
      new Array(5).fill("sent")
    );
  });

  it("gives up a refused letter once another one goes out", async () => {
    const broken = await seedAccount({
      user: { createdAt: daysAgo(2) },
    });
    await newAccount();
    const requests = stubResend(({ idempotencyKey }) =>
      idempotencyKey === `welcome:${broken}`
        ? { status: 422, name: "validation_error" }
        : "ok"
    );

    const result = await runLifecycleEmails();

    expect(requests).toHaveLength(2);
    expect(result).toMatchObject({ failedCount: 1 });
    await expect(readSends(broken)).resolves.toMatchObject([
      { status: "failed", errorCode: "validation_error" },
    ]);
  });

  it.each([
    [
      "deleted",
      async (userId: string): Promise<unknown> =>
        db
          .update(user)
          .set({ deletedAt: new Date() })
          .where(eq(user.id, userId)),
    ],
    [
      "unsubscribed",
      (userId: string): Promise<unknown> =>
        setSubscription({ userId, isSubscribed: false, source: "one_click" }),
    ],
  ])(
    "sends nothing to an account %s after the choice",
    async (_name, change) => {
      const userId = await subscriber();
      // The flag is read between the choice and the send.
      stubLettersFlag(async () => {
        await change(userId);
        return true;
      });
      const requests = stubResend();

      await runLifecycleEmails();

      expect(requests).toEqual([]);
      await expect(readSends(userId)).resolves.toEqual([]);
    }
  );

  it("marks a low balance of subscribers and clears it for anybody", async () => {
    const low = await seedAccount({
      state: {},
      isSubscribed: true,
      balanceMinor: 7499,
    });
    const unsubscribed = await seedAccount({
      state: {},
      balanceMinor: 100,
    });
    const back = await seedAccount({
      state: { lowBalanceSince: daysAgo(5) },
      balanceMinor: 7500,
    });
    stubResend();

    await runLifecycleEmails();

    await expect(readState(low)).resolves.toMatchObject({
      lowBalanceSince: TIPS_TIME,
    });
    for (const userId of [unsubscribed, back]) {
      await expect(readState(userId)).resolves.toMatchObject({
        lowBalanceSince: null,
      });
    }
  });

  it("sends letter 3 in place of 4, then letter 4 for the next episode", async () => {
    const userId = await seedAccount({
      state: {},
      isSubscribed: true,
      balanceMinor: 2000,
      lastMessageAt: daysAgo(1),
    });
    await db.insert(emailSend).values({
      userId,
      kind: "models",
      dedupeKey: `models:${userId}`,
      status: "sent",
      attempts: 1,
      createdAt: daysAgo(30),
      sentAt: daysAgo(30),
    });
    const requests = stubResend();

    await runLifecycleEmails();

    // Four days on the balance is back, then low again: a new episode.
    const setBalance = async (topupAmount: number): Promise<void> => {
      await db
        .update(balance)
        .set({ topupAmount })
        .where(eq(balance.userId, userId));
      await runLifecycleEmails();
    };
    vi.setSystemTime(new Date(TIPS_TIME.getTime() + 4 * DAY_MS));
    await setBalance(10_000);
    minutesLater(10);
    await setBalance(100);

    const episode = (await readState(userId))?.lowBalanceSince?.toISOString();
    expect(requests.map(({ idempotencyKey }) => idempotencyKey)).toEqual([
      `saving:${userId}`,
      `low_balance:${userId}:${episode}`,
    ]);
  });

  it("only counts what it would send where it may not send", async () => {
    const userId = await newAccount();
    await subscriber();
    vi.stubEnv("RESEND_BASE_URL", "");
    const requests = stubResend();

    const result = await runLifecycleEmails();

    expect(result).toMatchObject({
      mode: "dry_run",
      undecided: 1,
      due: { models: 1 },
    });
    expect(requests).toEqual([]);
    await expect(readState(userId)).resolves.toBeUndefined();
    await expect(readSends()).resolves.toEqual([]);
  });
});
