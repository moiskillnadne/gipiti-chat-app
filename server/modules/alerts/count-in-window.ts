import { getUpstashClient } from "@/server/integrations/redis/client";
import { withTimeLimit } from "./with-time-limit";

/**
 * Counts different members of a fixed window, in Redis so that all instances
 * share them, and in memory when Redis is missing or slow.
 */

const REDIS_TIME_LIMIT_MS = 1500;

const memory = new Map<string, { members: Set<string>; resetsAt: number }>();

export type Counted = {
  /** Different members in the window, this one included. */
  count: number;
  isNew: boolean;
};

const countInMemory = (
  key: string,
  member: string,
  windowSeconds: number
): Counted => {
  const now = Date.now();
  const previous = memory.get(key);
  const window =
    previous && previous.resetsAt > now
      ? previous
      : { members: new Set<string>(), resetsAt: now + windowSeconds * 1000 };
  const isNew = !window.members.has(member);
  window.members.add(member);
  memory.set(key, window);

  return { count: window.members.size, isNew };
};

const countInRedis = async (
  redis: NonNullable<ReturnType<typeof getUpstashClient>>,
  key: string,
  member: string,
  windowSeconds: number
): Promise<Counted> => {
  const added = await redis.sadd(key, member);
  // Every time, not only for the first: a set whose expiry once failed to be
  // set would otherwise grow and alert for good.
  await redis.expire(key, windowSeconds, "NX");

  return { count: await redis.scard(key), isNew: added === 1 };
};

export const countInWindow = async ({
  key,
  member,
  windowSeconds,
  logPrefix,
}: {
  key: string;
  member: string;
  windowSeconds: number;
  /** Whose count it is, for the log: `[integrations]`. */
  logPrefix: string;
}): Promise<Counted> => {
  try {
    const redis = getUpstashClient();
    if (redis) {
      return await withTimeLimit(
        countInRedis(redis, key, member, windowSeconds),
        REDIS_TIME_LIMIT_MS
      );
    }
  } catch (error) {
    console.warn(`${logPrefix} Redis unavailable, counting in memory`, {
      errorName: error instanceof Error ? error.name : "unknown",
    });
  }

  return countInMemory(key, member, windowSeconds);
};
