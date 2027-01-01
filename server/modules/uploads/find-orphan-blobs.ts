import { sql } from "drizzle-orm";

import { APP_RELEASE_STORE_PREFIX } from "@/lib/app-release/release-schema";
import type { DatabaseExecutor } from "@/server/db/connection";
import { blobDeletion } from "@/server/db/schema";
import {
  collectStrings,
  decodePathname,
  extractOwnBlobUrls,
  findRawUrls,
  MAX_BLOB_URL_LENGTH,
  pathnameOfBlobUrl,
  toCanonicalBlobUrl,
  toReferenceKey,
} from "@/server/modules/uploads/blob-urls";
import { buildReferenceSources } from "@/server/modules/uploads/queries/blob-references";

const SOURCE_PAGE_SIZE = 2000;
/** A larger share of the store looks like a mistake, not like leftovers. */
const MAX_ORPHAN_SHARE = 0.3;
/** Fewer files of this store than this in the database: a strange pair. */
const MIN_MATCHED_FILES = 100;
/** Most of what the database refers to must be in its own store. */
const MIN_FOUND_SHARE = 0.5;
/**
 * A younger file may be an attachment not yet sent, or one a retry in an open
 * tab will send again.
 */
export const ORPHAN_MIN_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** How many shorter readings of a URL's tail are kept, one character apart. */
const MAX_TAIL_READINGS = 16;
const READ_FRONT_PREFIX = "/_blob-read/";
const QUERY_OR_FRAGMENT = /[?#]/;
/** What may follow a URL in a sentence or in markdown. */
const TAIL_CHARACTER = /[.,;:!?*_~)\]]/;
const ENCODED_PERCENT = /%25/g;
const ENCODED_COLON = /%3A/gi;
const ENCODED_SLASH = /%2F/gi;

/** The `pathname` of `list()` lacks the random suffix, so only `url` is read. */
export type StoreBlob = {
  url: string;
  size: number;
  uploadedAt: Date;
};

export type StorePage = { blobs: StoreBlob[]; cursor?: string };

/**
 * The Android app's releases: nothing in the database refers to them, the code
 * does (`lib/app-release/`).
 */
const isAppReleaseFile = ({ url }: StoreBlob): boolean =>
  new URL(url).pathname.startsWith(`/${APP_RELEASE_STORE_PREFIX}`);

/**
 * The ways the end of a raw URL can be read: as written, shorter by each of
 * its last tail characters, and with the whole tail cut off. Keeping one file
 * too many is cheap, deleting one that is referred to is not.
 */
const readingsOfUrl = (rawUrl: string): string[] => {
  let end = rawUrl.length;
  while (end > 0 && TAIL_CHARACTER.test(rawUrl[end - 1])) {
    end -= 1;
  }
  const shortest = Math.max(end, rawUrl.length - MAX_TAIL_READINGS);
  const readings = [rawUrl.slice(0, end)];
  for (let length = rawUrl.length; length > shortest; length -= 1) {
    readings.push(rawUrl.slice(0, length));
  }

  return readings.filter(({ length }) => length <= MAX_BLOB_URL_LENGTH);
};

/**
 * The text of a link carried inside a query, such as `/_next/image?url=…`,
 * with its scheme and slashes back. An `&` there ends the carried link.
 */
const decodeCarriedLinks = (text: string): string =>
  text
    .replaceAll("&", " ")
    .replace(ENCODED_PERCENT, "%")
    .replace(ENCODED_COLON, ":")
    .replace(ENCODED_SLASH, "/");

const toKey = (pathname: string): string =>
  toReferenceKey(decodePathname(pathname));

const toKeyOfUrl = (url: string): string =>
  toKey(pathnameOfBlobUrl(toCanonicalBlobUrl(url) ?? url));

/** The keys of the files these values refer to, by store URL or read front. */
export const collectReferenceKeys = (
  values: unknown,
  storeHost: string
): string[] => {
  const written = collectStrings(values);
  const texts = [
    ...written,
    ...written.filter((text) => text.includes("%")).map(decodeCarriedLinks),
  ];
  const ownKeys = extractOwnBlobUrls(texts, storeHost).map(toKeyOfUrl);
  const prefixes = [`https://${storeHost}/`, READ_FRONT_PREFIX];
  const looseKeys = texts.flatMap((text) =>
    prefixes.flatMap((prefix) =>
      findRawUrls(text, prefix)
        .map((raw) => raw.slice(prefix.length).split(QUERY_OR_FRAGMENT, 1)[0])
        .flatMap(readingsOfUrl)
        .map(toKey)
    )
  );

  return [...ownKeys, ...looseKeys];
};

/**
 * The files something in this database refers to: the sources the cron reads
 * (`buildReferenceSources`), page by page, and the queue, which the cron takes
 * care of.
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

  for (const source of buildReferenceSources(null)) {
    let lastKey = "00000000-0000-0000-0000-000000000000";
    for (;;) {
      const rows = [
        ...(await database.execute<{ key: string; body: string }>(
          sql`SELECT key, body FROM (${source}) AS source
            WHERE key > ${lastKey} ORDER BY key LIMIT ${SOURCE_PAGE_SIZE}`
        )),
      ];
      if (rows.length === 0) {
        break;
      }
      add(rows.map(({ body }) => body));
      lastKey = rows.at(-1)?.key ?? lastKey;
    }
  }
  add(await database.select({ url: blobDeletion.url }).from(blobDeletion));

  return keys;
};

export type OrphanReport = {
  scannedCount: number;
  scannedBytes: number;
  orphans: StoreBlob[];
  orphanBytes: number;
  /** How many files the database refers to. */
  referencedCount: number;
  /** How many of the listed files are among them. */
  matchedCount: number;
};

/**
 * Why deleting these orphans looks like a mistake: a wrong or partial database
 * makes a whole store look orphaned. Empty when nothing is suspicious.
 */
export const findDeletionWarnings = ({
  scannedCount,
  scannedBytes,
  orphans,
  orphanBytes,
  referencedCount,
  matchedCount,
}: OrphanReport): string[] => {
  const warnings: string[] = [];
  if (
    orphans.length > scannedCount * MAX_ORPHAN_SHARE ||
    orphanBytes > scannedBytes * MAX_ORPHAN_SHARE
  ) {
    warnings.push("More than 30% of the store would be deleted");
  }
  if (matchedCount < MIN_MATCHED_FILES) {
    warnings.push(`The database refers to only ${matchedCount} of these files`);
  }
  if (matchedCount < referencedCount * MIN_FOUND_SHARE) {
    warnings.push("Most files the database refers to are not in this store");
  }

  return warnings;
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
    // Left out of the counts too, so the shares stay those of the other files.
    blobs.push(...page.blobs.filter((blob) => !isAppReleaseFile(blob)));
    cursor = page.cursor;
  } while (cursor);

  const referenced = await readReferencedKeys(database, storeHost);
  const unmatched = blobs.filter(({ url }) => !referenced.has(toKeyOfUrl(url)));
  const orphans = unmatched.filter(
    ({ uploadedAt }) =>
      now.getTime() - uploadedAt.getTime() >= ORPHAN_MIN_AGE_MS
  );
  const totalSize = (files: StoreBlob[]): number =>
    files.reduce((total, { size }) => total + size, 0);

  return {
    scannedCount: blobs.length,
    scannedBytes: totalSize(blobs),
    orphans,
    orphanBytes: totalSize(orphans),
    referencedCount: referenced.size,
    matchedCount: blobs.length - unmatched.length,
  };
};
