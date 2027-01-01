import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { toSignInLimitKey } from "@/server/http/sign-in-limit-key";

/** Prefix of every limiter that was asked, in order. */
const { asked, refused, withAnalytics } = vi.hoisted(() => ({
  asked: [] as string[],
  /** Prefixes of the limiters that keep statistics. */
  withAnalytics: new Set<string>(),
  refused: new Set<string>(),
}));

vi.mock("@upstash/ratelimit", () => ({
  Ratelimit: class {
    static slidingWindow = (tokens: number) => tokens;
    static fixedWindow = (tokens: number) => tokens;
    private readonly prefix: string;
    private readonly tokens: number;
    constructor({
      prefix,
      limiter,
      analytics,
    }: {
      prefix: string;
      limiter: number;
      analytics?: boolean;
    }) {
      if (analytics) {
        withAnalytics.add(prefix);
      }
      this.prefix = prefix;
      this.tokens = limiter;
    }
    getRemaining(key: string) {
      const uses = asked.filter((one) => one === `${this.prefix} ${key}`);

      return Promise.resolve({
        remaining: refused.has(this.prefix)
          ? 0
          : Math.max(0, this.tokens - uses.length),
      });
    }
    limit(key: string) {
      asked.push(`${this.prefix} ${key}`);
      const uses = asked.filter((one) => one === `${this.prefix} ${key}`);

      return Promise.resolve({
        success: !refused.has(this.prefix) && uses.length <= this.tokens,
      });
    }
  },
}));
/** Keys a `SET NX` has taken. */
const taken = vi.hoisted(() => new Set<string>());

vi.mock("@/server/integrations/redis/client", () => ({
  getUpstashClient: () => ({
    set: (key: string) => {
      const isFree = !taken.has(key);
      taken.add(key);

      return Promise.resolve(isFree ? "OK" : null);
    },
    ttl: () => Promise.resolve(42),
  }),
}));

const RAW_VALUES = /ivan|mail\.ru|1234567|203\.0\.113/;

const load = () => import("@/server/http/rate-limit");

/** A key as Redis gets it. */
const hashed = (value: string): string => toSignInLimitKey(value);

beforeEach(() => {
  vi.stubEnv("AUTH_SECRET", "a-secret-of-the-test");
  asked.length = 0;
  refused.clear();
  taken.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("the limits of sign-in codes", () => {
  it("counts a sender by address and by service account", async () => {
    const { checkSignInCodeSendRateLimit, checkSignInCodeGuessRateLimit } =
      await load();
    const sender = { ip: "203.0.113.1", serviceAccount: "vk:7" };

    await checkSignInCodeSendRateLimit(sender);
    await checkSignInCodeGuessRateLimit(sender);

    expect(asked).toEqual([
      `ratelimit:signin-code-send-ip ${hashed("203.0.113.1")}`,
      `ratelimit:signin-code-send-account ${hashed("vk:7")}`,
      `ratelimit:signin-code-check-ip ${hashed("203.0.113.1")}`,
      `ratelimit:signin-code-check-account ${hashed("vk:7")}`,
    ]);
  });

  it("counts the mailbox by the hour, then by the day", async () => {
    const { checkSignInCodeMailboxGuessRateLimit } = await load();

    await checkSignInCodeMailboxGuessRateLimit("Ivan@Mail.ru");

    expect(asked).toEqual([
      `ratelimit:signin-code-check-email ${hashed("ivan@mail.ru")}`,
      `ratelimit:signin-code-check-email-day ${hashed("ivan@mail.ru")}`,
    ]);
  });

  it("counts a first password apart from the sign-in of the same mailbox", async () => {
    const {
      checkSignInCodeMailboxSendRateLimit,
      checkSignInCodeMailboxGuessRateLimit,
    } = await load();

    await checkSignInCodeMailboxSendRateLimit("A@mail.ru", "first-password");
    await checkSignInCodeMailboxGuessRateLimit("a@mail.ru", "first-password");

    expect(asked).toEqual([
      `ratelimit:signin-code-send-email ${hashed("first-password:a@mail.ru")}`,
      `ratelimit:signin-code-check-email ${hashed("first-password:a@mail.ru")}`,
      `ratelimit:signin-code-check-email-day ${hashed("first-password:a@mail.ru")}`,
    ]);
  });

  it("gives each mailbox one letter a minute, going back and forth too", async () => {
    const { takeSignInCodeMailboxPause } = await load();

    expect(await takeSignInCodeMailboxPause("a@mail.ru")).toEqual({
      success: true,
    });
    expect(await takeSignInCodeMailboxPause("b@mail.ru")).toEqual({
      success: true,
    });
    expect(await takeSignInCodeMailboxPause("A@mail.ru")).toEqual({
      success: false,
      waitSeconds: 42,
    });
  });

  it("lets five notices of a linked service reach a mailbox a day", async () => {
    const { checkServiceLinkedNoticeRateLimit } = await load();
    const results: boolean[] = [];

    for (let notice = 0; notice < 6; notice += 1) {
      results.push(
        (await checkServiceLinkedNoticeRateLimit("A@mail.ru")).success
      );
    }

    expect(results).toEqual([true, true, true, true, true, false]);
    expect(asked[0]).toBe(
      `ratelimit:signin-link-notice ${hashed("a@mail.ru")}`
    );
  });

  it("counts nothing further once one limit refuses", async () => {
    refused.add("ratelimit:signin-code-check-email");
    const { checkSignInCodeMailboxGuessRateLimit } = await load();

    const result = await checkSignInCodeMailboxGuessRateLimit("a@mail.ru");

    expect(result.success).toBe(false);
    expect(asked).toHaveLength(1);
  });

  it("gives Redis no address and no service id, and keeps no statistics", async () => {
    const limits = await load();
    const email = "ivan@mail.ru";
    const sender = { ip: "203.0.113.1", serviceAccount: "yandex:1234567" };

    await limits.checkSignInStartRateLimit(sender.ip);
    await limits.checkSignInCodeSendRateLimit(sender);
    await limits.checkSignInCodeGuessRateLimit(sender);
    for (const purpose of ["sign-in", "first-password"] as const) {
      await limits.takeSignInCodeMailboxPause(email, purpose);
      await limits.checkSignInCodeMailboxSendRateLimit(email, purpose);
      await limits.checkSignInCodeMailboxGuessRateLimit(email, purpose);
    }
    await limits.checkServiceLinkedNoticeRateLimit(email);

    const keys = [...asked, ...taken];
    expect(keys).toHaveLength(14);
    expect(keys.join()).not.toMatch(RAW_VALUES);
    expect([...withAnalytics].filter((one) => one.includes("signin"))).toEqual(
      []
    );
    // The older limiters keep theirs, so the mock does see the option.
    expect(withAnalytics.size).toBeGreaterThan(0);
  });

  it("hashes with the app's secret", () => {
    const before = hashed("ivan@mail.ru");
    vi.stubEnv("AUTH_SECRET", "another-secret");

    expect(hashed("ivan@mail.ru")).not.toBe(before);
  });
});

describe("looking at a mailbox's hour", () => {
  it("counts nothing and sees what was counted", async () => {
    const {
      checkSignInCodeMailboxSendRateLimit,
      peekSignInCodeMailboxSendRateLimit,
    } = await load();
    const look = () =>
      peekSignInCodeMailboxSendRateLimit("ivan@mail.ru", "first-password");

    for (let index = 0; index < 6; index += 1) {
      expect((await look()).success).toBe(true);
    }
    expect(asked).toEqual([]);
    for (let index = 0; index < 5; index += 1) {
      await checkSignInCodeMailboxSendRateLimit(
        "ivan@mail.ru",
        "first-password"
      );
    }

    expect((await look()).success).toBe(false);
  });
});
