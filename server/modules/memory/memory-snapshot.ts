import { z } from "zod/v4";

import { getUpstashClient } from "@/server/integrations/redis/client";
import {
  SNAPSHOT_REDIS_TIMEOUT_MS,
  SNAPSHOT_TTL_SECONDS,
} from "@/server/modules/memory/memory-config";

/*
 * The facts a chat answers with, kept in Redis for as long as the chat goes on
 * without a long pause, so that a fact learnt elsewhere does not rewrite its
 * cached prompt. Not in the database: a forgotten text must not stay there.
 * Without it a turn reads the live facts, which costs only the prompt cache.
 */

const versionSchema = z
  .object({
    id: z.string(),
    editedAt: z.string().nullable(),
    isEnabled: z.boolean(),
  })
  .nullable();
const factsSchema = z.object({ records: z.string(), count: z.number() });
const snapshotSchema = z.object({
  versions: z.object({ account: versionSchema, project: versionSchema }),
  account: factsSchema,
  project: factsSchema,
});

export type MemorySnapshot = z.infer<typeof snapshotSchema>;
export type SnapshotVersions = MemorySnapshot["versions"];

export type SnapshotKey = {
  userId: string;
  chatId: string;
  projectId: string | null;
};

const toRedisKey = ({ userId, chatId, projectId }: SnapshotKey): string =>
  `memory-snapshot:v1:${userId}:${chatId}:${projectId ?? "none"}`;

class SnapshotTimeoutError extends Error {
  override readonly name = "SnapshotTimeoutError";
}

/** A hung socket must not hold a turn. */
const withTimeout = async <Value>(work: Promise<Value>): Promise<Value> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new SnapshotTimeoutError()),
      SNAPSHOT_REDIS_TIMEOUT_MS
    );
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
};

const logFailure = (operation: "read" | "write", error: unknown): void => {
  const reason = error instanceof SnapshotTimeoutError ? "timeout" : "failed";
  console.warn("[memory] snapshot", { code: `${operation}_${reason}` });
};

let hasWarnedNoRedis = false;

export type SnapshotRead =
  /** `snapshot` is null when the chat has none. */
  | { isAvailable: true; snapshot: MemorySnapshot | null }
  /** Redis cannot be asked: there is no point in writing either. */
  | { isAvailable: false };

/** Reads the chat's snapshot and starts its time anew. Never throws. */
export const readSnapshot = async (key: SnapshotKey): Promise<SnapshotRead> => {
  const redis = getUpstashClient();
  if (!redis) {
    if (!hasWarnedNoRedis) {
      hasWarnedNoRedis = true;
      console.warn("[memory] snapshot", { code: "no_redis" });
    }
    return { isAvailable: false };
  }
  try {
    const stored = await withTimeout(
      redis.getex(toRedisKey(key), { ex: SNAPSHOT_TTL_SECONDS })
    );
    const parsed = snapshotSchema.safeParse(stored);
    return { isAvailable: true, snapshot: parsed.success ? parsed.data : null };
  } catch (error) {
    logFailure("read", error);
    return { isAvailable: false };
  }
};

/** Never throws. */
export const writeSnapshot = async (
  key: SnapshotKey,
  snapshot: MemorySnapshot
): Promise<void> => {
  const redis = getUpstashClient();
  if (!redis) {
    return;
  }
  try {
    await withTimeout(
      redis.set(toRedisKey(key), snapshot, { ex: SNAPSHOT_TTL_SECONDS })
    );
  } catch (error) {
    logFailure("write", error);
  }
};
