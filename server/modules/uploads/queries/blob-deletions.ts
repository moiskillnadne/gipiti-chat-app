import { and, asc, eq, inArray, lt, lte, type SQL, sql } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { blobDeletion, chat, message } from "@/server/db/schema";
import { resolveOwnBlobHost } from "@/server/integrations/blob/blob-config";
import { extractOwnBlobUrls } from "@/server/modules/uploads/blob-urls";
import { BLOB_DELETION_DELAY_MS } from "@/server/modules/uploads/upload-windows";

const INSERT_CHUNK_SIZE = 500;

export type BlobDeletionEntry = {
  userId: string;
  url: string;
  isProjectFile?: boolean;
};

/**
 * Puts files into the deletion queue, to be looked at an hour from now.
 * Queuing a file again starts it over. Sorted, so that two transactions
 * queuing the same files lock them in one order.
 */
export const queueBlobDeletions = async (
  entries: BlobDeletionEntry[],
  executor: DatabaseExecutor = db
): Promise<void> => {
  const unique = new Map(
    entries.map((entry) => [`${entry.userId} ${entry.url}`, entry])
  );
  const rows = [...unique.keys()].sort().map((key) => {
    const {
      userId,
      url,
      isProjectFile = false,
    } = unique.get(key) as BlobDeletionEntry;

    return {
      userId,
      url,
      isProjectFile,
      notBefore: new Date(Date.now() + BLOB_DELETION_DELAY_MS),
    };
  });

  for (let start = 0; start < rows.length; start += INSERT_CHUNK_SIZE) {
    await executor
      .insert(blobDeletion)
      .values(rows.slice(start, start + INSERT_CHUNK_SIZE))
      .onConflictDoUpdate({
        target: [blobDeletion.userId, blobDeletion.url],
        set: {
          notBefore: sql`excluded.not_before`,
          isProjectFile: sql`"BlobDeletion".is_project_file OR excluded.is_project_file`,
          attempts: 0,
          lastError: null,
        },
      });
  }
};

/**
 * Queues the files of our store named by the messages that match `condition`.
 * Call it in the transaction that deletes those messages, before the delete.
 */
export const queueBlobsOfMessages = async (
  condition: SQL | undefined,
  executor: DatabaseExecutor
): Promise<void> => {
  const storeHost = resolveOwnBlobHost();
  if (!storeHost) {
    return;
  }

  const rows = await executor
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
    executor
  );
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

export const postponeBlobDeletion = async ({
  id,
  notBefore,
  lastError,
}: {
  id: string;
  notBefore: Date;
  lastError: string;
}): Promise<void> => {
  await db
    .update(blobDeletion)
    .set({ notBefore, lastError })
    .where(eq(blobDeletion.id, id));
};
