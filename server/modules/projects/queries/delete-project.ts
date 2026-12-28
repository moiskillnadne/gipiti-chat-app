import { ChatSDKError } from "@/lib/errors";
import { db } from "@/server/db/connection";
import { deleteProjectOwnedByUser } from "@/server/modules/projects/queries/delete-project-owned-by-user";

export async function deleteProject({
  id,
  userId,
}: {
  id: string;
  userId: string;
}): Promise<void> {
  try {
    await db.transaction(
      async (tx) =>
        await deleteProjectOwnedByUser({ projectId: id, userId }, tx)
    );
  } catch (_error) {
    throw new ChatSDKError("bad_request:database", "Failed to delete project");
  }
}
