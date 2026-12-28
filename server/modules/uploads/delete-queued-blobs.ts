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
  releaseBlobDeletions,
  removeBlobDeletions,
} from "@/server/modules/uploads/queries/blob-deletions";
import {
  deleteRowsOfDeletedBlobs,
  findReferencedNeedles,
  getDocumentOwners,
} from "@/server/modules/uploads/queries/blob-references";

const LOG_PREFIX = "[blob-deletion]";
const BATCH_SIZE = 100;
/**
 * Files with no known owner handled per batch; their search reads everybody's
 * rows, and many of them must not hold up the rest.
 */
export const UNOWNED_PER_BATCH = 20;
/** This many single deletes failing in a row means the store is down. */
const MAX_FAILURES_IN_A_ROW = 3;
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

type Run = { now: Date; leaseUntil: Date; startedAt: number };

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

const isOutOfTime = ({ startedAt }: Run): boolean =>
  Date.now() - startedAt >= DELETION_TIME_BUDGET_MS;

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

/** Keeps the rows for a later run, each with a delay that doubles. */
const postponeFailed = async (
  rows: ClaimedBlobDeletion[],
  { error, run }: { error: unknown; run: Run }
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
      leaseUntil: run.leaseUntil,
      notBefore: new Date(run.now.getTime() + delay),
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

/** Back to the queue untried, for the next run. */
const release = async (
  rows: ClaimedBlobDeletion[],
  run: Run
): Promise<void> => {
  await releaseBlobDeletions({
    ids: rows.map(({ id }) => id),
    leaseUntil: run.leaseUntil,
    notBefore: new Date(run.now.getTime() + HOUR_MS),
  });
};

type Selection = { deletable: ClassifiedDeletion[]; failedCount: number };

/**
 * The rows whose files may go: owned by the user (or by nobody known) and
 * referred to by nothing. One reference query per user, and one over all
 * users for the files with no known owner; a failed one postpones its own
 * rows only.
 */
const selectDeletable = async (
  rows: ClassifiedDeletion[],
  run: Run
): Promise<Selection> => {
  const scopes = groupBy(
    rows.filter(({ ownership }) => ownership !== "foreign"),
    ({ ownership, userId }) => (ownership === "proven" ? userId : null)
  );
  const selection: Selection = { deletable: [], failedCount: 0 };
  for (const [userId, scopeRows] of scopes) {
    try {
      const candidates = scopeRows
        .map((row) => ({
          row,
          needles: toReferenceNeedles(row.url, {
            isOwnerProven: userId !== null,
          }),
        }))
        // No safe needle: the file is kept.
        .filter(({ needles }) => needles.length > 0);
      const referenced = await findReferencedNeedles({
        userId,
        needles: candidates.flatMap(({ needles }) => needles),
      });
      selection.deletable.push(
        ...candidates
          .filter(({ needles }) =>
            needles.every((needle) => !referenced.has(needle))
          )
          .map(({ row }) => row)
      );
    } catch (error) {
      await postponeFailed(scopeRows, { error, run });
      selection.failedCount += scopeRows.length;
    }
  }

  // A row of a failed scope is postponed, so removing it as kept finds nothing.
  return selection;
};

const removeDeleted = async (
  rows: ClassifiedDeletion[],
  { leaseUntil }: Run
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

type Deletion = {
  deletedCount: number;
  failedCount: number;
  isStoreDown: boolean;
};

/**
 * One row at a time, after the batch failed: a URL the store refuses must not
 * cost the others their attempts.
 */
const deleteOneByOne = async (
  rows: ClassifiedDeletion[],
  run: Run
): Promise<Deletion> => {
  const result = { deletedCount: 0, failedCount: 0, isStoreDown: false };
  let failuresInARow = 0;
  for (const [index, row] of rows.entries()) {
    if (failuresInARow >= MAX_FAILURES_IN_A_ROW || isOutOfTime(run)) {
      await release(rows.slice(index), run);
      result.isStoreDown = failuresInARow >= MAX_FAILURES_IN_A_ROW;
      break;
    }
    try {
      await deleteBlobsByUrls(listDeletionTargets(row.url));
    } catch (error) {
      await postponeFailed([row], { error, run });
      result.failedCount += 1;
      failuresInARow += 1;
      continue;
    }
    await removeDeleted([row], run);
    result.deletedCount += 1;
    failuresInARow = 0;
  }

  return result;
};

const deleteRows = async (
  rows: ClassifiedDeletion[],
  run: Run
): Promise<Deletion> => {
  if (rows.length === 0) {
    return { deletedCount: 0, failedCount: 0, isStoreDown: false };
  }
  try {
    await deleteBlobsByUrls(
      rows.flatMap(({ url }) => listDeletionTargets(url))
    );
  } catch (error) {
    console.warn(`${LOG_PREFIX} a batch failed, deleting one by one:`, error);
    return await deleteOneByOne(rows, run);
  }
  await removeDeleted(rows, run);

  return { deletedCount: rows.length, failedCount: 0, isStoreDown: false };
};

/**
 * Deletes the files of the queue that are due: checks each again (our store,
 * the user's, referred to by nothing), deletes the blobs, then the rows that
 * described them and the queue rows. What the store refuses stays for later.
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

  const run: Run = {
    now,
    leaseUntil: new Date(now.getTime() + CLAIM_LEASE_MS),
    startedAt: Date.now(),
  };
  while (!isOutOfTime(run)) {
    const claimed = await claimBlobDeletions({
      now,
      leaseUntil: run.leaseUntil,
      limit: BATCH_SIZE,
      maxAttempts: MAX_DELETION_ATTEMPTS,
    });
    if (claimed.length === 0) {
      break;
    }

    const classified = await classify(claimed, storeHost);
    const overflow = classified
      .filter(({ ownership }) => ownership === "unproven")
      .slice(UNOWNED_PER_BATCH);
    await release(overflow, run);
    const overflowIds = new Set(overflow.map(({ id }) => id));
    const handled = classified.filter(({ id }) => !overflowIds.has(id));

    const { deletable, failedCount } = await selectDeletable(handled, run);
    const deletableIds = new Set(deletable.map(({ id }) => id));
    const keptIds = handled
      .filter(({ id }) => !deletableIds.has(id))
      .map(({ id }) => id);
    await removeBlobDeletions({ ids: keptIds, leaseUntil: run.leaseUntil });

    const deletion = await deleteRows(deletable, run);
    result.keptCount += keptIds.length - failedCount;
    result.deletedCount += deletion.deletedCount;
    result.failedCount += failedCount + deletion.failedCount;
    if (deletion.isStoreDown) {
      break;
    }
  }

  return result;
};
