/**
 * Counts the files of the Blob store that nothing in the database refers to,
 * left over from before deleted chats and projects removed their files.
 *
 *   BLOB_READ_WRITE_TOKEN=... POSTGRES_URL=... pnpm exec tsx scripts/find-orphan-blobs.ts
 *
 * Read-only unless `--delete` is passed, and then it asks for the number of
 * files before it deletes. When the result looks like a mistake (more than 30%
 * of the store, or a database that knows few of its files) it also wants
 * `--delete-despite-warnings=<that number>`. Both variables must be those of ONE environment,
 * and no other environment may write to the same store: its files would look
 * like orphans.
 */
import { createInterface } from "node:readline/promises";
import { del, list } from "@vercel/blob";
import { inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import { toBlobStoreHost } from "@/lib/blob/blob-front-routing";
import { document, upload } from "@/server/db/schema";
import {
  findDeletionWarnings,
  findOrphanBlobs,
  type OrphanReport,
  type StorePage,
} from "@/server/modules/uploads/find-orphan-blobs";

const DELETE_CHUNK_SIZE = 100;
const BYTES_IN_MEGABYTE = 1024 * 1024;
const OVERRIDE_FLAG = "--delete-despite-warnings=";

const listPage = async (cursor?: string): Promise<StorePage> => {
  const page = await list({ cursor, limit: 1000 });

  return {
    blobs: page.blobs.map(({ url, size, uploadedAt }) => ({
      url,
      size,
      uploadedAt: new Date(uploadedAt),
    })),
    cursor: page.hasMore ? page.cursor : undefined,
  };
};

const printReport = ({
  scannedCount,
  orphans,
  orphanBytes,
  referencedCount,
}: OrphanReport): void => {
  console.log(`Files in the store: ${scannedCount}`);
  console.log(`Files the database refers to: ${referencedCount}`);
  console.log(
    `Orphans older than 7 days: ${orphans.length}, ${(orphanBytes / BYTES_IN_MEGABYTE).toFixed(1)} MB`
  );
};

const confirmCount = async (count: number): Promise<boolean> => {
  const readline = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  const answer = await readline.question(
    `This cannot be undone. Type ${count} to delete ${count} files: `
  );
  readline.close();

  return answer.trim() === String(count);
};

const main = async (): Promise<void> => {
  const storeHost = toBlobStoreHost(process.env.BLOB_READ_WRITE_TOKEN);
  const databaseUrl = process.env.POSTGRES_URL;
  if (!(storeHost && databaseUrl)) {
    throw new Error("Set BLOB_READ_WRITE_TOKEN and POSTGRES_URL");
  }
  console.log(`Store: ${storeHost}`);
  console.log(`Database host: ${new URL(databaseUrl).host}`);

  const client = postgres(databaseUrl, { max: 1 });
  const database = drizzle(client);
  const scan = (): Promise<OrphanReport> =>
    findOrphanBlobs({ database, storeHost, listPage, now: new Date() });

  try {
    const report = await scan();
    printReport(report);
    if (!process.argv.includes("--delete") || report.orphans.length === 0) {
      return;
    }
    const warnings = findDeletionWarnings(report);
    const isOverridden = process.argv.includes(
      `${OVERRIDE_FLAG}${report.orphans.length}`
    );
    if (warnings.length > 0 && !isOverridden) {
      throw new Error(
        `Refusing to delete: ${warnings.join("; ")}. If this is right, add ${OVERRIDE_FLAG}${report.orphans.length}`
      );
    }
    if (!(await confirmCount(report.orphans.length))) {
      console.log("Nothing was deleted");
      return;
    }

    // Read again: something may refer to a file by now.
    const confirmed = new Set(report.orphans.map(({ url }) => url));
    const urls = (await scan()).orphans
      .map(({ url }) => url)
      .filter((url) => confirmed.has(url));
    for (let start = 0; start < urls.length; start += DELETE_CHUNK_SIZE) {
      const chunk = urls.slice(start, start + DELETE_CHUNK_SIZE);
      await del(chunk);
      await database.delete(upload).where(inArray(upload.url, chunk));
      await database.delete(document).where(inArray(document.content, chunk));
    }
    console.log(`Deleted ${urls.length} files`);
  } finally {
    await client.end();
  }
};

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
