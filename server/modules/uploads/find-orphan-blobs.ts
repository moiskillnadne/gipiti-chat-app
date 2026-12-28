import { gt, sql } from "drizzle-orm";

import type { DatabaseExecutor } from "@/server/db/connection";
import {
  blobDeletion,
  integrationAction,
  memoryFact,
  message,
  project,
  projectFile,
} from "@/server/db/schema";
import {
  collectStrings,
  decodePathname,
  extractOwnBlobUrls,
  findRawUrls,
  pathnameOfBlobUrl,
  toReferenceKey,
} from "@/server/modules/uploads/blob-urls";

const MESSAGE_PAGE_SIZE = 2000;
/** A younger file may be an attachment that is still being written about. */
export const ORPHAN_MIN_AGE_MS = 24 * 60 * 60 * 1000;
const READ_FRONT_PREFIX = "/_blob-read/";
const QUERY_OR_FRAGMENT = /[?#]/;
/** What may follow a URL in a sentence or in markdown. */
const TAIL_CHARACTER = /[.,;:!?*_~)\]]/;

export type StoreBlob = {
  url: string;
  pathname: string;
  size: number;
  uploadedAt: Date;
};

export type StorePage = { blobs: StoreBlob[]; cursor?: string };

/**
 * Every way the end of a raw URL can be read. Keeping one file too many is
 * cheap, deleting one that is referred to is not.
 */
const readingsOfUrl = (rawUrl: string): string[] => {
  const isTrimmable = TAIL_CHARACTER.test(rawUrl.slice(-1));

  return isTrimmable
    ? [rawUrl, ...readingsOfUrl(rawUrl.slice(0, -1))]
    : [rawUrl];
};

const toKey = (pathname: string): string =>
  toReferenceKey(decodePathname(pathname));

/** The keys of the files these values refer to, by store URL or read front. */
export const collectReferenceKeys = (
  values: unknown,
  storeHost: string
): string[] => {
  const ownPathnames = extractOwnBlobUrls(values, storeHost).map(
    pathnameOfBlobUrl
  );
  const prefixes = [`https://${storeHost}/`, READ_FRONT_PREFIX];
  const looseReadings = collectStrings(values).flatMap((text) =>
    prefixes.flatMap((prefix) =>
      findRawUrls(text, prefix)
        .map((raw) => raw.slice(prefix.length).split(QUERY_OR_FRAGMENT, 1)[0])
        .flatMap(readingsOfUrl)
    )
  );

  return [...ownPathnames, ...looseReadings].map(toKey);
};

/**
 * The files something in this database refers to. `Document` and `Upload`
 * rows do not count: they describe a file and outlive the chat that showed it.
 * A queued file counts, the cron takes care of it.
 */
export const readReferencedKeys = async (
  database: DatabaseExecutor,
  storeHost: string
): Promise<Set<string>> => {
  const keys = new Set<string>();
  const add = (values: unknown): void => {
    for (const key of collectReferenceKeys(values, storeHost)) {
      keys.add(key);
    }
  };

  let lastId = "00000000-0000-0000-0000-000000000000";
  for (;;) {
    const rows = await database
      .select({
        id: message.id,
        parts: message.parts,
        attachments: message.attachments,
      })
      .from(message)
      .where(gt(message.id, lastId))
      .orderBy(message.id)
      .limit(MESSAGE_PAGE_SIZE);
    if (rows.length === 0) {
      break;
    }
    add(rows.map(({ parts, attachments }) => [parts, attachments]));
    lastId = rows.at(-1)?.id ?? lastId;
  }

  const files = await database
    .select({ url: projectFile.blobUrl, pathname: projectFile.pathname })
    .from(projectFile);
  add(files.map(({ url }) => url));
  for (const { pathname } of files) {
    keys.add(toKey(pathname));
  }
  add(await database.select({ text: project.contextEntries }).from(project));
  add(
    await database
      .select({ text: integrationAction.toolArguments })
      .from(integrationAction)
  );
  add(
    await database
      .select({ text: memoryFact.text })
      .from(memoryFact)
      .where(sql`strpos(${memoryFact.text}, 'http') > 0`)
  );
  add(await database.select({ url: blobDeletion.url }).from(blobDeletion));

  return keys;
};

export type OrphanReport = {
  scannedCount: number;
  orphans: StoreBlob[];
  orphanBytes: number;
  /** How many files the database refers to; 0 is a sign of the wrong database. */
  referencedCount: number;
};

/** Lists the store page by page and keeps the files nothing refers to. */
export const findOrphanBlobs = async ({
  database,
  storeHost,
  listPage,
  now,
}: {
  database: DatabaseExecutor;
  storeHost: string;
  listPage: (cursor?: string) => Promise<StorePage>;
  now: Date;
}): Promise<OrphanReport> => {
  // The store is listed first: a file uploaded while the database is read is
  // then either absent from the list or too young.
  const blobs: StoreBlob[] = [];
  let cursor: string | undefined;
  do {
    const page = await listPage(cursor);
    blobs.push(...page.blobs);
    cursor = page.cursor;
  } while (cursor);

  const referenced = await readReferencedKeys(database, storeHost);
  const orphans = blobs.filter(
    ({ pathname, uploadedAt }) =>
      now.getTime() - uploadedAt.getTime() >= ORPHAN_MIN_AGE_MS &&
      !referenced.has(toKey(pathname))
  );

  return {
    scannedCount: blobs.length,
    orphans,
    orphanBytes: orphans.reduce((total, { size }) => total + size, 0),
    referencedCount: referenced.size,
  };
};
