import { getUpstashClient } from "@/server/integrations/redis/client";
import type { OpsAlert } from "./ops-alert";
import { withTimeLimit } from "./with-time-limit";

const WINDOW_SECONDS = 60 * 60;
const WINDOW_MS = WINDOW_SECONDS * 1000;
/** Messages of one kind per hour, so that a broken database cannot send hundreds. */
export const MAX_ALERTS_PER_KEY_PER_HOUR = 10;
const REDIS_TIME_LIMIT_MS = 1500;
const MAX_REMEMBERED = 500;

export type AlertSlot = { isAllowed: boolean; isLastThisHour: boolean };

const REFUSED: AlertSlot = { isAllowed: false, isLastThisHour: false };

const seenUntil = new Map<string, number>();
const counts = new Map<string, { count: number; resetsAt: number }>();

const toSlot = (sent: number): AlertSlot => ({
  isAllowed: sent <= MAX_ALERTS_PER_KEY_PER_HOUR,
  isLastThisHour: sent === MAX_ALERTS_PER_KEY_PER_HOUR,
});

/** The same rules in the memory of one server instance, for when Redis is down. */
const takeFromMemory = (key: string, seenKey: string): AlertSlot => {
  const now = Date.now();
  if ((seenUntil.get(seenKey) ?? 0) > now) {
    return REFUSED;
  }
  if (seenUntil.size >= MAX_REMEMBERED) {
    seenUntil.delete(seenUntil.keys().next().value ?? "");
  }
  seenUntil.set(seenKey, now + WINDOW_MS);

  const previous = counts.get(key);
  const window =
    previous && previous.resetsAt > now
      ? previous
      : { count: 0, resetsAt: now + WINDOW_MS };
  window.count += 1;
  counts.set(key, window);

  return toSlot(window.count);
};

const takeFromRedis = async (
  redis: NonNullable<ReturnType<typeof getUpstashClient>>,
  key: string,
  seenKey: string
): Promise<AlertSlot> => {
  const isNew = await redis.set(`ops-alert:seen:${seenKey}`, 1, {
    nx: true,
    ex: WINDOW_SECONDS,
  });
  if (!isNew) {
    return REFUSED;
  }
  const countKey = `ops-alert:count:${key}`;
  const sent = await redis.incr(countKey);
  if (sent === 1) {
    await redis.expire(countKey, WINDOW_SECONDS);
  }

  return toSlot(sent);
};

/**
 * Whether this alert may be delivered now: once per `key` + `dedupeId` in an
 * hour, and a capped number per `key`. Counted in Redis, so all instances share
 * it; in memory when Redis is missing or slow.
 */
export const takeAlertSlot = async ({
  key,
  dedupeId,
}: Pick<OpsAlert, "key" | "dedupeId">): Promise<AlertSlot> => {
  const seenKey = `${key}:${dedupeId ?? ""}`;

  try {
    const redis = getUpstashClient();
    if (redis) {
      return await withTimeLimit(
        takeFromRedis(redis, key, seenKey),
        REDIS_TIME_LIMIT_MS
      );
    }
  } catch (error) {
    console.warn("[ops-alert] Redis unavailable, limiting in memory", {
      errorName: error instanceof Error ? error.name : "unknown",
    });
  }

  return takeFromMemory(key, seenKey);
};
