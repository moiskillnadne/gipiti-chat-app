import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Prefix of every limiter that was asked, in order. */
const { asked, refused } = vi.hoisted(() => ({
  asked: [] as string[],
  refused: new Set<string>(),
}));

vi.mock("@upstash/ratelimit", () => ({
  Ratelimit: class {
    static slidingWindow = (tokens: number) => tokens;
    static fixedWindow = (tokens: number) => tokens;
    private readonly prefix: string;
    private readonly tokens: number;
    constructor({ prefix, limiter }: { prefix: string; limiter: number }) {
      this.prefix = prefix;
      this.tokens = limiter;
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

const load = () => import("@/server/http/rate-limit");

beforeEach(() => {
  asked.length = 0;
  refused.clear();
  taken.clear();
});
afterEach(() => vi.restoreAllMocks());

describe("the limits of sign-in codes", () => {
  it("counts a sender by address and by service account", async () => {
    const { checkSignInCodeSendRateLimit, checkSignInCodeGuessRateLimit } =
      await load();
    const sender = { ip: "203.0.113.1", serviceAccount: "vk:7" };

    await checkSignInCodeSendRateLimit(sender);
    await checkSignInCodeGuessRateLimit(sender);

    expect(asked).toEqual([
      "ratelimit:signin-code-send-ip 203.0.113.1",
      "ratelimit:signin-code-send-account vk:7",
      "ratelimit:signin-code-check-ip 203.0.113.1",
      "ratelimit:signin-code-check-account vk:7",
    ]);
  });

  it("counts the mailbox by the hour, then by the day", async () => {
    const { checkSignInCodeMailboxGuessRateLimit } = await load();

    await checkSignInCodeMailboxGuessRateLimit("Ivan@Mail.ru");

    expect(asked).toEqual([
      "ratelimit:signin-code-check-email ivan@mail.ru",
      "ratelimit:signin-code-check-email-day ivan@mail.ru",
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
      "ratelimit:signin-code-send-email first-password:a@mail.ru",
      "ratelimit:signin-code-check-email first-password:a@mail.ru",
      "ratelimit:signin-code-check-email-day first-password:a@mail.ru",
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
    expect(asked[0]).toBe("ratelimit:signin-link-notice a@mail.ru");
  });

  it("counts nothing further once one limit refuses", async () => {
    refused.add("ratelimit:signin-code-check-email");
    const { checkSignInCodeMailboxGuessRateLimit } = await load();

    const result = await checkSignInCodeMailboxGuessRateLimit("a@mail.ru");

    expect(result.success).toBe(false);
    expect(asked).toHaveLength(1);
  });
});
