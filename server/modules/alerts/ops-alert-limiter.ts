import { getUpstashClient } from "@/server/integrations/redis/client";
import type { OpsAlert } from "./ops-alert";
import { withTimeLimit } from "./with-time-limit";

const WINDOW_SECONDS = 60 * 60;
const WINDOW_MS = WINDOW_SECONDS * 1000;
/** Messages of one kind per hour, so that a broken database cannot send hundreds. */
export const MAX_ALERTS_PER_KEY_PER_HOUR = 10;
const REDIS_TIME_LIMIT_MS = 1500;
const MAX_REMEMBERED = 500;

export type AlertSlot = {
  isAllowed: boolean;
  isLastThisHour: boolean;
  /** Gives the claim back after a failed delivery. Never rejects. */
  release: () => Promise<void>;
};

const REFUSED: AlertSlot = {
  isAllowed: false,
  isLastThisHour: false,
  release: () => Promise.resolve(),
};

const seenUntil = new Map<string, number>();
const counts = new Map<string, { count: number; resetsAt: number }>();

const toSlot = (sent: number, release: () => Promise<void>): AlertSlot => ({
  isAllowed: sent <= MAX_ALERTS_PER_KEY_PER_HOUR,
  isLastThisHour: sent === MAX_ALERTS_PER_KEY_PER_HOUR,
  release,
});

/** The same rules in the memory of one server instance, for when Redis is down. */
const takeFromMemory = (
  key: string,
  seenKey: string,
  dedupeSeconds: number
): AlertSlot => {
  const now = Date.now();
  if ((seenUntil.get(seenKey) ?? 0) > now) {
    return REFUSED;
  }
  if (seenUntil.size >= MAX_REMEMBERED) {
    seenUntil.delete(seenUntil.keys().next().value ?? "");
  }
  seenUntil.set(seenKey, now + dedupeSeconds * 1000);

  const previous = counts.get(key);
  const window =
    previous && previous.resetsAt > now
      ? previous
      : { count: 0, resetsAt: now + WINDOW_MS };
  window.count += 1;
  counts.set(key, window);

  return toSlot(window.count, () => {
    seenUntil.delete(seenKey);
    window.count -= 1;
    return Promise.resolve();
  });
};

const takeFromRedis = async (
  redis: NonNullable<ReturnType<typeof getUpstashClient>>,
  key: string,
  seenKey: string,
  dedupeSeconds: number
): Promise<AlertSlot> => {
  const seenRedisKey = `ops-alert:seen:${seenKey}`;
  const isNew = await redis.set(seenRedisKey, 1, {
    nx: true,
    ex: dedupeSeconds,
  });
  if (!isNew) {
    return REFUSED;
  }
  const countKey = `ops-alert:count:${key}`;
  const sent = await redis.incr(countKey);
  // Every time, not only for the first: a counter whose expiry once failed
  // to be set would otherwise silence this kind for good.
  await redis.expire(countKey, WINDOW_SECONDS, "NX");

  return toSlot(sent, async () => {
    try {
      await withTimeLimit(
        Promise.all([redis.del(seenRedisKey), redis.decr(countKey)]),
        REDIS_TIME_LIMIT_MS
      );
    } catch (error) {
      console.warn("[ops-alert] could not release the claim", {
        key,
        errorName: error instanceof Error ? error.name : "unknown",
      });
    }
  });
};

/**
 * Whether this alert may be delivered now: once per `key` + `dedupeId` in an
 * hour (or `dedupeSeconds`), and a capped number per `key`. Counted in Redis,
 * so all instances share it; in memory when Redis is missing or slow.
 */
export const takeAlertSlot = async ({
  key,
  dedupeId,
  dedupeSeconds = WINDOW_SECONDS,
}: Pick<
  OpsAlert,
  "key" | "dedupeId" | "dedupeSeconds"
>): Promise<AlertSlot> => {
  const seenKey = `${key}:${dedupeId ?? ""}`;

  try {
    const redis = getUpstashClient();
    if (redis) {
      return await withTimeLimit(
        takeFromRedis(redis, key, seenKey, dedupeSeconds),
        REDIS_TIME_LIMIT_MS
      );
    }
  } catch (error) {
    console.warn("[ops-alert] Redis unavailable, limiting in memory", {
      errorName: error instanceof Error ? error.name : "unknown",
    });
  }

  return takeFromMemory(key, seenKey, dedupeSeconds);
};
