import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  createTurnClaims,
  type RedisClaimClient,
  TURN_CLAIM_TTL_MS,
} from "@/app/api/v1/chats/_lib/turn-claim";

const REF = { userId: "user-1", chatId: "chat-1", turnId: "turn-1" };

/** SET NX and the compare-and-delete script, in memory. */
const fakeRedis = () => {
  const keys = new Map<string, string>();
  const client: RedisClaimClient = {
    set: (key, value) => {
      if (keys.has(key)) {
        return Promise.resolve(null);
      }
      keys.set(key, value);
      return Promise.resolve("OK");
    },
    get: (key) => Promise.resolve(keys.get(key) ?? null),
    eval: (_script, [key], [token]) => {
      if (keys.get(key) === token) {
        keys.delete(key);
      }
      return Promise.resolve(0);
    },
  };
  return { keys, client };
};

beforeEach(() => {
  vi.spyOn(console, "error").mockReturnValue(undefined);
});

describe.each([
  ["Redis", () => fakeRedis().client],
  ["no Redis", () => null],
])("turn claims with %s", (_label, makeClient) => {
  it("gives a turn id to one request until it is released", async () => {
    const { claim } = createTurnClaims({ client: makeClient() });

    const first = await claim(REF);

    expect(first).not.toBeNull();
    expect(await claim(REF)).toBeNull();
    await first?.release();
    expect(await claim(REF)).not.toBeNull();
  });
});

describe("turn claims", () => {
  it("releases only its own claim", async () => {
    const redis = fakeRedis();
    const { claim } = createTurnClaims({ client: redis.client });
    const first = await claim(REF);
    const [[key]] = [...redis.keys];
    redis.keys.set(key, "another-holder");

    await first?.release();

    expect(redis.keys.get(key)).toBe("another-holder");
  });

  it("keeps a claim whose answer was lost and repeated", async () => {
    const redis = fakeRedis();
    // The first SET is stored, then sent again and answered "taken".
    const { claim } = createTurnClaims({
      client: {
        ...redis.client,
        set: async (key, value, options) => {
          await redis.client.set(key, value, options);
          return redis.client.set(key, value, options);
        },
      },
    });

    const held = await claim(REF);

    expect(held).not.toBeNull();
    expect(await claim(REF)).toBeNull();
    await held?.release();
    expect(redis.keys.size).toBe(0);
  });

  it("releases in Redis a claim taken in process after a failure", async () => {
    const redis = fakeRedis();
    // Redis stores the claim, but the answer never arrives.
    const { claim } = createTurnClaims({
      client: {
        ...redis.client,
        set: async (key, value, options) => {
          await redis.client.set(key, value, options);
          throw new Error("lost");
        },
      },
    });
    const held = await claim(REF);

    await held?.release();

    expect(redis.keys.size).toBe(0);
  });

  it("refuses a taken turn id when its holder cannot be read", async () => {
    const { claim } = createTurnClaims({
      client: {
        ...fakeRedis().client,
        set: () => Promise.resolve(null),
        get: () => Promise.reject(new Error("down")),
      },
    });

    expect(await claim(REF)).toBeNull();
  });

  it("expires an unreleased claim in process", async () => {
    let now = 0;
    const { claim } = createTurnClaims({ client: null, now: () => now });
    await claim(REF);

    now = TURN_CLAIM_TTL_MS;

    expect(await claim(REF)).not.toBeNull();
  });

  it("claims in process when Redis fails, and never rejects on release", async () => {
    const failing: RedisClaimClient = {
      set: () => Promise.reject(new Error("down")),
      get: () => Promise.reject(new Error("down")),
      eval: () => Promise.reject(new Error("down")),
    };
    const { claim } = createTurnClaims({ client: failing });

    const first = await claim(REF);

    expect(first).not.toBeNull();
    expect(await claim(REF)).toBeNull();
    await expect(first?.release()).resolves.toBeUndefined();
  });
});
