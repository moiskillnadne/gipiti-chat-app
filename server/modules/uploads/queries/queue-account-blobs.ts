import { eq } from "drizzle-orm";

import type { DatabaseExecutor } from "@/server/db/connection";
import { document, projectFile, upload } from "@/server/db/schema";
import { resolveOwnBlobHost } from "@/server/integrations/blob/blob-config";
import { extractOwnBlobUrls } from "@/server/modules/uploads/blob-urls";
import { queueBlobDeletions } from "@/server/modules/uploads/queries/blob-deletions";

/**
 * Queues the files of the account's uploads, documents and project files. Call
 * it before those rows are deleted, in their transaction. Unlike the queueing
 * of an ordinary delete, a failure here fails the deletion. The files of
 * messages are queued with the chats.
 */
export const queueAccountBlobs = async (
  userId: string,
  executor: DatabaseExecutor
): Promise<void> => {
  const storeHost = resolveOwnBlobHost();
  const projectFiles = await executor
    .select({ url: projectFile.blobUrl })
    .from(projectFile)
    .where(eq(projectFile.userId, userId));
  await queueBlobDeletions(
    projectFiles.map(({ url }) => ({ userId, url, isProjectFile: true })),
    executor
  );
  if (!storeHost) {
    return;
  }

  const uploads = await executor
    .select({ url: upload.url, pathname: upload.pathname })
    .from(upload)
    .where(eq(upload.userId, userId));
  const documents = await executor
    .select({ content: document.content })
    .from(document)
    .where(eq(document.userId, userId));
  // `isProjectFile` says the file was proven the account's before its row
  // went: a generated file's address alone does not say whose it is.
  await queueBlobDeletions(
    extractOwnBlobUrls(
      documents.map(({ content }) => content),
      storeHost
    ).map((url) => ({ userId, url, isProjectFile: true })),
    executor
  );
  const urls = [
    // An unfinished upload has no URL yet, and its bytes may still arrive.
    ...uploads.flatMap(({ url, pathname }) => [
      `https://${storeHost}/${pathname}`,
      ...(url ? [url] : []),
    ]),
  ];
  await queueBlobDeletions(
    urls.map((url) => ({ userId, url })),
    executor
  );
};
