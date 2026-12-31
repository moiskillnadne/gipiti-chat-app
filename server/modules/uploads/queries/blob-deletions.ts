import { and, asc, eq, inArray, lt, lte, type SQL, sql } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { blobDeletion, chat, message } from "@/server/db/schema";
import { resolveOwnBlobHost } from "@/server/integrations/blob/blob-config";
import {
  extractOwnBlobUrls,
  toCanonicalBlobUrl,
} from "@/server/modules/uploads/blob-urls";
import { BLOB_DELETION_DELAY_MS } from "@/server/modules/uploads/upload-windows";

const INSERT_CHUNK_SIZE = 500;

export type BlobDeletionEntry = {
  userId: string;
  url: string;
  isProjectFile?: boolean;
};

/**
 * Puts files into the deletion queue, to be looked at after `delayMs`. A URL
 * is stored in its canonical spelling, and one that has none is left out.
 * Queuing a file again starts it over, never bringing it closer. Sorted, so
 * that two transactions queuing the same files lock them in one order.
 */
export const queueBlobDeletions = async (
  entries: BlobDeletionEntry[],
  executor: DatabaseExecutor = db,
  delayMs = BLOB_DELETION_DELAY_MS
): Promise<void> => {
  const unique = new Map<string, BlobDeletionEntry>();
  for (const entry of entries) {
    const url = toCanonicalBlobUrl(entry.url);
    if (url) {
      unique.set(`${entry.userId} ${url}`, { ...entry, url });
    }
  }
  const notBefore = new Date(Date.now() + delayMs);
  const rows = [...unique.keys()].sort().map((key) => {
    const {
      userId,
      url,
      isProjectFile = false,
    } = unique.get(key) as BlobDeletionEntry;

    return { userId, url, isProjectFile, notBefore };
  });

  for (let start = 0; start < rows.length; start += INSERT_CHUNK_SIZE) {
    await executor
      .insert(blobDeletion)
      .values(rows.slice(start, start + INSERT_CHUNK_SIZE))
      .onConflictDoUpdate({
        target: [blobDeletion.userId, blobDeletion.url],
        set: {
          notBefore: sql`GREATEST("BlobDeletion".not_before, excluded.not_before)`,
          isProjectFile: sql`"BlobDeletion".is_project_file OR excluded.is_project_file`,
          attempts: 0,
          lastError: null,
        },
      });
  }
};

/**
 * Runs the queueing in a savepoint of the deleting transaction. A failure is
 * logged and rolls back the queueing alone: a file left behind can be found
 * later, a chat the user cannot delete cannot.
 */
export const queueWithoutBlocking = async (
  executor: DatabaseExecutor,
  queue: (savepoint: DatabaseExecutor) => Promise<void>
): Promise<void> => {
  try {
    await executor.transaction(queue);
  } catch (error) {
    console.error(
      "[blob-deletion] files of deleted rows were not queued:",
      error
    );
  }
};

/**
 * Queues the files of our store named by the messages that match `condition`.
 * Call it in the transaction that deletes those messages, before the delete.
 * Never fails the delete, unless `isStrict`: then a failure is the caller's, for
 * a delete that must not go through leaving files nothing can find again.
 */
export const queueBlobsOfMessages = async (
  condition: SQL | undefined,
  executor: DatabaseExecutor,
  delayMs?: number,
  { isStrict = false }: { isStrict?: boolean } = {}
): Promise<void> => {
  const storeHost = resolveOwnBlobHost();
  if (!storeHost) {
    return;
  }

  const queue = async (queueExecutor: DatabaseExecutor): Promise<void> => {
    const rows = await queueExecutor
      .select({
        userId: chat.userId,
        parts: message.parts,
        attachments: message.attachments,
      })
      .from(message)
      .innerJoin(chat, eq(chat.id, message.chatId))
      .where(
        and(
          condition,
          sql`strpos(${message.parts}::text || ${message.attachments}::text, ${storeHost}) > 0`
        )
      );

    await queueBlobDeletions(
      rows.flatMap(({ userId, parts, attachments }) =>
        extractOwnBlobUrls([parts, attachments], storeHost).map((url) => ({
          userId,
          url,
        }))
      ),
      queueExecutor,
      delayMs
    );
  };

  await (isStrict ? queue(executor) : queueWithoutBlocking(executor, queue));
};

export type ClaimedBlobDeletion = {
  id: string;
  userId: string;
  url: string;
  isProjectFile: boolean;
  /** Counts this run. */
  attempts: number;
};

/**
 * Takes a batch of due rows for this run by moving them to `leaseUntil`.
 * `SKIP LOCKED` keeps two runs apart; the lease keeps them apart afterwards,
 * so no transaction is open while the files are checked and deleted.
 */
export const claimBlobDeletions = async ({
  now,
  leaseUntil,
  limit,
  maxAttempts,
}: {
  now: Date;
  leaseUntil: Date;
  limit: number;
  maxAttempts: number;
}): Promise<ClaimedBlobDeletion[]> =>
  await db.transaction(async (tx) => {
    const due = tx
      .select({ id: blobDeletion.id })
      .from(blobDeletion)
      .where(
        and(
          lte(blobDeletion.notBefore, now),
          lt(blobDeletion.attempts, maxAttempts)
        )
      )
      .orderBy(asc(blobDeletion.notBefore))
      .limit(limit)
      .for("update", { skipLocked: true });

    return await tx
      .update(blobDeletion)
      .set({
        notBefore: leaseUntil,
        attempts: sql`${blobDeletion.attempts} + 1`,
      })
      .where(inArray(blobDeletion.id, due))
      .returning({
        id: blobDeletion.id,
        userId: blobDeletion.userId,
        url: blobDeletion.url,
        isProjectFile: blobDeletion.isProjectFile,
        attempts: blobDeletion.attempts,
      });
  });

/**
 * Removes claimed rows. A row queued again since the claim has another
 * `not_before` and stays for a later run.
 */
export const removeBlobDeletions = async (
  { ids, leaseUntil }: { ids: string[]; leaseUntil: Date },
  executor: DatabaseExecutor = db
): Promise<void> => {
  if (ids.length === 0) {
    return;
  }
  await executor
    .delete(blobDeletion)
    .where(
      and(inArray(blobDeletion.id, ids), eq(blobDeletion.notBefore, leaseUntil))
    );
};

/** A claimed row that was not handled, unless it was queued again since. */
const isStillClaimed = (ids: string[], leaseUntil: Date) =>
  and(inArray(blobDeletion.id, ids), eq(blobDeletion.notBefore, leaseUntil));

export const postponeBlobDeletion = async ({
  id,
  leaseUntil,
  notBefore,
  lastError,
}: {
  id: string;
  leaseUntil: Date;
  notBefore: Date;
  lastError: string;
}): Promise<void> => {
  await db
    .update(blobDeletion)
    .set({ notBefore, lastError })
    .where(isStillClaimed([id], leaseUntil));
};

/** Gives claimed rows back untried: the claim does not count as an attempt. */
export const releaseBlobDeletions = async ({
  ids,
  leaseUntil,
  notBefore,
}: {
  ids: string[];
  leaseUntil: Date;
  notBefore: Date;
}): Promise<void> => {
  if (ids.length === 0) {
    return;
  }
  await db
    .update(blobDeletion)
    .set({ notBefore, attempts: sql`${blobDeletion.attempts} - 1` })
    .where(isStillClaimed(ids, leaseUntil));
};

/**
 * The claimed rows nobody has queued again since. Read right before the store
 * call: a retry during the reference search gives the file another week.
 */
export const readStillClaimedIds = async ({
  ids,
  leaseUntil,
}: {
  ids: string[];
  leaseUntil: Date;
}): Promise<Set<string>> => {
  const rows = await db
    .select({ id: blobDeletion.id })
    .from(blobDeletion)
    .where(isStillClaimed(ids, leaseUntil));

  return new Set(rows.map(({ id }) => id));
};
