import { getUpstashClient } from "@/server/integrations/redis/client";

/** How long a turn id stays taken once a model may have been called. */
export const TURN_CLAIM_TTL_MS = 24 * 60 * 60 * 1000;

// Deletes the claim only while it is still the caller's.
const RELEASE_CLAIM_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

/** The Upstash commands a claim needs. */
export type RedisClaimClient = {
  set: (
    key: string,
    value: string,
    options: { nx: true; px: number }
  ) => Promise<unknown>;
  get: (key: string) => Promise<unknown>;
  eval: (script: string, keys: string[], args: string[]) => Promise<unknown>;
};

export type TurnClaim = {
  /** Gives the turn id back. Never rejects. */
  release: () => Promise<void>;
};

type ClaimBackend = {
  take: (key: string, token: string) => Promise<boolean>;
  release: (key: string, token: string) => Promise<void>;
};

type TurnRef = { userId: string; chatId: string; turnId: string };

const redisBackend = (client: RedisClaimClient): ClaimBackend => ({
  take: async (key, token) => {
    const taken = await client.set(key, token, {
      nx: true,
      px: TURN_CLAIM_TTL_MS,
    });
    if (taken !== null) {
      return true;
    }
    // The client repeats a request whose answer was lost: "taken" may be by
    // this very call. A failed read must not reach the fallback, which would
    // let a duplicate run.
    try {
      return (await client.get(key)) === token;
    } catch (error) {
      console.error("[turn-claim] owner check failed, refusing", { error });
      return false;
    }
  },
  release: async (key, token) => {
    await client.eval(RELEASE_CLAIM_SCRIPT, [key], [token]);
  },
});

/** Per-process claims, for a machine without Redis and for a Redis failure. */
const memoryBackend = (now: () => number): ClaimBackend => {
  const claims = new Map<string, { token: string; expiresAt: number }>();

  const dropExpired = () => {
    for (const [key, { expiresAt }] of claims) {
      if (expiresAt <= now()) {
        claims.delete(key);
      }
    }
  };

  return {
    // Synchronous, so check-and-take cannot interleave within the process.
    take: (key, token) => {
      dropExpired();
      if (claims.has(key)) {
        return Promise.resolve(false);
      }
      claims.set(key, { token, expiresAt: now() + TURN_CLAIM_TTL_MS });
      return Promise.resolve(true);
    },
    release: (key, token) => {
      if (claims.get(key)?.token === token) {
        claims.delete(key);
      }
      return Promise.resolve();
    },
  };
};

/**
 * Makes one `turnId` run once: a repeated `regenerate` or a doubled request is
 * refused. `claim` answers null when the turn id is taken. A Redis failure does
 * not block the turn: it is claimed in this process instead.
 */
export const createTurnClaims = ({
  client,
  now = Date.now,
}: {
  client: RedisClaimClient | null;
  now?: () => number;
}) => {
  const fallback = memoryBackend(now);
  const primary = client ? redisBackend(client) : fallback;

  const claim = async ({
    userId,
    chatId,
    turnId,
  }: TurnRef): Promise<TurnClaim | null> => {
    const key = `turn-claim:${userId}:${chatId}:${turnId}`;
    const token = crypto.randomUUID();

    let holder = primary;
    let isTaken: boolean;
    try {
      isTaken = await primary.take(key, token);
    } catch (error) {
      console.error("[turn-claim] claim failed, using in-process claims", {
        userId,
        chatId,
        error,
      });
      holder = fallback;
      isTaken = await fallback.take(key, token);
    }
    if (!isTaken) {
      return null;
    }

    const releaseOn = async (backend: ClaimBackend): Promise<void> => {
      try {
        await backend.release(key, token);
      } catch (error) {
        console.error("[turn-claim] release failed", {
          userId,
          chatId,
          error,
        });
      }
    };

    return {
      release: async () => {
        await releaseOn(holder);
        // A failed claim may still have reached Redis.
        if (holder !== primary) {
          await releaseOn(primary);
        }
      },
    };
  };

  return { claim };
};

let defaultClaims: ReturnType<typeof createTurnClaims> | undefined;

/** Takes the claim on a turn id, or null when it is already taken. */
export const claimTurn = (ref: TurnRef): Promise<TurnClaim | null> => {
  defaultClaims ??= createTurnClaims({ client: getUpstashClient() });
  return defaultClaims.claim(ref);
};
