import { and, eq } from "drizzle-orm";
import { ChatSDKError } from "@/lib/errors";
import { db } from "@/server/db/connection";
import { projectFile } from "@/server/db/schema";
import {
  queueBlobDeletions,
  queueWithoutBlocking,
} from "@/server/modules/uploads/queries/blob-deletions";

/** Deletes the file row and queues its blob for deletion. */
export async function deleteProjectFileRecord({
  id,
  userId,
}: {
  id: string;
  userId: string;
}): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      const deleted = await tx
        .delete(projectFile)
        .where(and(eq(projectFile.id, id), eq(projectFile.userId, userId)))
        .returning({ url: projectFile.blobUrl });
      await queueWithoutBlocking(tx, (savepoint) =>
        queueBlobDeletions(
          deleted.map(({ url }) => ({ userId, url, isProjectFile: true })),
          savepoint
        )
      );
    });
  } catch (_error) {
    throw new ChatSDKError(
      "bad_request:database",
      "Failed to delete project file"
    );
  }
}
