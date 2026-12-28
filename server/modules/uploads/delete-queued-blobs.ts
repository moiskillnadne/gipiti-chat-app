import { db } from "@/server/db/connection";
import { resolveOwnBlobHost } from "@/server/integrations/blob/blob-config";
import { deleteBlobsByUrls } from "@/server/integrations/blob/store";
import {
  type BlobOwnership,
  decideBlobOwnership,
  listDeletionTargets,
} from "@/server/modules/uploads/blob-ownership";
import {
  pathnameOfBlobUrl,
  toReferenceNeedles,
} from "@/server/modules/uploads/blob-urls";
import {
  type ClaimedBlobDeletion,
  claimBlobDeletions,
  postponeBlobDeletion,
  removeBlobDeletions,
} from "@/server/modules/uploads/queries/blob-deletions";
import {
  deleteRowsOfDeletedBlobs,
  findReferencedNeedles,
  getDocumentOwners,
} from "@/server/modules/uploads/queries/blob-references";

const LOG_PREFIX = "[blob-deletion]";
const BATCH_SIZE = 100;
/** A claimed row is nobody else's for this long, then it is due again. */
const CLAIM_LEASE_MS = 15 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const MAX_RETRY_DELAY_MS = 24 * HOUR_MS;
export const MAX_DELETION_ATTEMPTS = 10;
export const DELETION_TIME_BUDGET_MS = 30_000;

export type DeleteQueuedBlobsResult = {
  /** Queue rows whose files were deleted. */
  deletedCount: number;
  /** Rows dropped with nothing deleted: still referred to, or not the user's. */
  keptCount: number;
  /** Rows whose files the store refused to delete in this run. */
  failedCount: number;
};

type ClassifiedDeletion = ClaimedBlobDeletion & { ownership: BlobOwnership };

const groupBy = <Key, Item>(
  items: Item[],
  keyOf: (item: Item) => Key
): Map<Key, Item[]> => {
  const groups = new Map<Key, Item[]>();
  for (const item of items) {
    const key = keyOf(item);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }

  return groups;
};

const classify = async (
  rows: ClaimedBlobDeletion[],
  storeHost: string
): Promise<ClassifiedDeletion[]> => {
  const owners = await getDocumentOwners(rows.map(({ url }) => url));

  return rows.map((row) => ({
    ...row,
    ownership: decideBlobOwnership({
      ...row,
      storeHost,
      documentUserIds: owners.get(row.url) ?? [],
    }),
  }));
};

/**
 * The rows whose files may go: owned by the user (or by nobody known) and
 * referred to by nothing. One reference query per user, and one over all
 * users for the files with no known owner.
 */
const selectDeletable = async (
  rows: ClassifiedDeletion[]
): Promise<ClassifiedDeletion[]> => {
  const scopes = groupBy(
    rows.filter(({ ownership }) => ownership !== "foreign"),
    ({ ownership, userId }) => (ownership === "proven" ? userId : null)
  );
  const deletable: ClassifiedDeletion[] = [];
  for (const [userId, scopeRows] of scopes) {
    const referenced = await findReferencedNeedles({
      userId,
      needles: scopeRows.flatMap(({ url }) => toReferenceNeedles(url)),
    });
    deletable.push(
      ...scopeRows.filter(({ url }) =>
        toReferenceNeedles(url).every((needle) => !referenced.has(needle))
      )
    );
  }

  return deletable;
};

const removeDeleted = async (
  rows: ClassifiedDeletion[],
  leaseUntil: Date
): Promise<void> => {
  await db.transaction(async (tx) => {
    for (const [userId, userRows] of groupBy(rows, (row) => row.userId)) {
      const urls = userRows.flatMap(({ url }) => listDeletionTargets(url));
      await deleteRowsOfDeletedBlobs(
        { userId, urls, pathnames: urls.map(pathnameOfBlobUrl) },
        tx
      );
    }
    await removeBlobDeletions(
      { ids: rows.map(({ id }) => id), leaseUntil },
      tx
    );
  });
};

/** Keeps the rows for a later run, each with a delay that doubles. */
const postponeFailed = async (
  rows: ClassifiedDeletion[],
  { error, now }: { error: unknown; now: Date }
): Promise<void> => {
  const lastError = (error instanceof Error ? error.name : "unknown").slice(
    0,
    64
  );
  for (const { id, attempts } of rows) {
    const delay = Math.min(HOUR_MS * 2 ** (attempts - 1), MAX_RETRY_DELAY_MS);
    await postponeBlobDeletion({
      id,
      lastError,
      notBefore: new Date(now.getTime() + delay),
    });
  }

  const givenUpCount = rows.filter(
    ({ attempts }) => attempts >= MAX_DELETION_ATTEMPTS
  ).length;
  console.error(
    `${LOG_PREFIX} ${rows.length} files were not deleted, ${givenUpCount} given up:`,
    error
  );
};

/**
 * Deletes the files of the queue that are due: checks each again (our store,
 * the user's, referred to by nothing), deletes the blobs, then the rows that
 * described them and the queue rows. A store failure keeps the rows and ends
 * the run.
 */
export const deleteQueuedBlobs = async (
  now: Date
): Promise<DeleteQueuedBlobsResult> => {
  const result = { deletedCount: 0, keptCount: 0, failedCount: 0 };
  const storeHost = resolveOwnBlobHost();
  if (!storeHost) {
    console.warn(`${LOG_PREFIX} no Blob store is configured`);
    return result;
  }

  const startedAt = Date.now();
  while (Date.now() - startedAt < DELETION_TIME_BUDGET_MS) {
    const leaseUntil = new Date(now.getTime() + CLAIM_LEASE_MS);
    const claimed = await claimBlobDeletions({
      now,
      leaseUntil,
      limit: BATCH_SIZE,
      maxAttempts: MAX_DELETION_ATTEMPTS,
    });
    if (claimed.length === 0) {
      break;
    }

    const deletable = await selectDeletable(await classify(claimed, storeHost));
    const deletableIds = new Set(deletable.map(({ id }) => id));
    const keptIds = claimed
      .filter(({ id }) => !deletableIds.has(id))
      .map(({ id }) => id);
    await removeBlobDeletions({ ids: keptIds, leaseUntil });
    result.keptCount += keptIds.length;

    if (deletable.length === 0) {
      continue;
    }
    try {
      await deleteBlobsByUrls(
        deletable.flatMap(({ url }) => listDeletionTargets(url))
      );
    } catch (error) {
      await postponeFailed(deletable, { error, now });
      result.failedCount += deletable.length;
      break;
    }
    await removeDeleted(deletable, leaseUntil);
    result.deletedCount += deletable.length;
  }

  return result;
};
